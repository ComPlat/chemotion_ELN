# frozen_string_literal: true

module Ai
  # Client for the reaction prediction service (forward, retrosynthesis,
  # impurity and template lookups) configured in +Rails.configuration.inference+.
  #
  # Public methods return the parsed JSON body of the service, decorated with
  # structure drawings where the UI needs them. On a transport or parse failure
  # they return +{ 'error' => ERROR_MESSAGE }+ instead of raising.
  module Forwardinf
    ERROR_MESSAGE = 'Prediction server not available. Please try again later.'
    ID_PATTERN = /\A[\w-]+\z/.freeze
    RETRO_TIMEOUT = 500

    RETRO_DEFAULTS = {
      max_depth: 4, max_branching: 25, expansion_time: 60, max_ppg: 100, template_count: 100,
      max_cum_prob: 0.995, filter_threshold: 0.25, return_first: 'true',
      chemical_property_logic: 'none', max_chemprop_c: 0, max_chemprop_n: 0, max_chemprop_o: 0, max_chemprop_h: 0,
      chemical_popularity_logic: 'none', min_chempop_reactants: 5, min_chempop_products: 5
    }.freeze

    class InvalidIdError < ArgumentError; end

    module_function

    # Forward prediction of the products of a reaction.
    #
    # @param params [Hash] symbol keys:
    #   +:reactant+ reactant SMILES (dot-separated), +:reagent+ and +:solvent+ SMILES (may be blank),
    #   +:num_res+ number of outcomes, +:products+ expected product SMILES,
    #   +:flag+ when true only report whether +:products+ is among the outcomes
    # @return [Hash] service response; with +:flag+ it carries +'match'+, otherwise
    #   each outcome carries +'png'+, +'buyables'+ and +'is_buyable'+
    def products(params)
      query = { reactants: params[:reactant], reagents: params[:reagent], solvent: params[:solvent],
                num_results: params[:num_res] }
      json = InferenceClient.get_json('/api/forward/', query: query)
      outcomes = Array(json['outcomes'])
      if params[:flag]
        json['match'] = outcomes.any? { |outcome| outcome['smiles'] == params[:products] }
      else
        outcomes.each do |node|
          node['png'] = svg(node['smiles'])
          add_buyables(node)
        end
      end
      json
    rescue StandardError => e
      error_body(e)
    end

    # Retrosynthesis tree for a target molecule.
    #
    # @param smiles [String] target SMILES
    # @param settings [Hash] optional +max_ppg+, +expansion_time+, +max_depth+, +max_branching+ (clamped to
    #   {RetroSettings::LIMITS}) and +forbidden_molecule+ (one SMILES the routes must avoid)
    # @return [Hash] tree-builder response; every tree node carries +'svg'+ and buyables
    def retro(smiles, settings = {})
      query = RETRO_DEFAULTS.merge(RetroSettings.options(settings)).merge(smiles: smiles)
      json = InferenceClient.get_json('/api/treebuilder/', query: query, timeout: RETRO_TIMEOUT)
      add_first_steps(json, smiles, query[:forbidden_molecules])
      add_tree_drawings(json['trees'])
      target = json['request']
      target['svg'] = svg(Array(target['smiles']).first) if target.is_a?(Hash)
      json
    rescue StandardError => e
      error_body(e)
    end

    # Starts an impurity prediction task.
    #
    # @param params [Hash] +reactants+, +reagents+, +products+, +solvent+ SMILES
    # @return [Hash] service response, including the +'task_id'+ to poll with {.fetch_task}
    def impurity(params)
      JSON.parse(InferenceClient.request(:post, '/api/v2/impurity/', body: params.to_h).body)
    rescue StandardError => e
      error_body(e)
    end

    # Reaction template details.
    #
    # @param template_id [String] template identifier
    # @return [Hash] template response; +'template'+ carries an +'svg'+ drawing of its SMARTS
    def fetch_template(template_id)
      json = InferenceClient.get_json("/api/v2/template/#{safe_id(template_id)}")
      template = json['template']
      template['svg'] = png(template['reaction_smarts']) if template.is_a?(Hash)
      json
    rescue StandardError => e
      error_body(e)
    end

    # Status of an asynchronous (celery) task.
    #
    # @param task_id [String] task identifier returned by {.impurity}
    # @return [Hash] task status; once complete, each +predict_expand+ entry carries +'svg'+
    def fetch_task(task_id)
      json = InferenceClient.get_json("/api/v2/celery/task/#{safe_id(task_id)}")
      if json['message'] == 'Task complete!'
        Array(json.dig('output', 'predict_expand')).each { |mol| mol['svg'] = svg(mol['prd_smiles']) }
      end
      json
    rescue StandardError => e
      error_body(e)
    end

    # Structure drawing of a SMILES or reaction SMARTS.
    #
    # @param smiles [String]
    # @return [String] Base64-encoded SVG
    # @raise [StandardError] on transport failure; callers rescue
    def png(smiles)
      response = InferenceClient.request(:get, '/api/v2/draw/', query: { smiles: smiles, transparent: 'True' })
      Base64.strict_encode64(response.body.to_s)
    end

    # ASKCOS only draws a fixed 325x200 PNG, which blurs when the boxes are enlarged.
    #
    # @param smiles [String]
    # @return [String] Base64-encoded SVG, cropped to the molecule
    def svg(smiles)
      drawing = Chemotion::OpenBabelService.smi_to_trans_svg(smiles)
      width, height = drawing.scan(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).last
      drawing = drawing.sub(' width="200px" height="200px" viewBox="0 0 100 100"',
                            %( viewBox="#{DrawingBox.view_box(drawing) || "0 0 #{width} #{height}"}"))
                       .sub('<svg width="100" height="100"', %(<svg width="#{width}" height="#{height}"))
      Base64.strict_encode64(drawing)
    end

    # @param exception [Exception] logged server-side only
    # @return [Hash] generic error body for the client
    def error_body(exception)
      Rails.logger.error("[Ai::Forwardinf] #{exception.class}: #{exception.message}")
      { 'error' => ERROR_MESSAGE }
    end

    def add_tree_drawings(nodes)
      Array(nodes).each do |node|
        node['svg'] = svg(node['smiles'])
        add_buyables(node)
        add_tree_drawings(node['children'])
      end
    end

    def add_first_steps(json, smiles, avoid)
      return unless Array(json['trees']).sum { |tree| Array(tree['children']).size }.zero?

      json['trees'] = RetroFirstStep.trees(smiles, avoid: avoid)
      json['first_steps_only'] = json['trees'].any?
    end

    def add_buyables(node)
      buyables = InferenceClient.get_json('/api/v2/buyables/', query: { q: node['smiles'] })
      node['buyables'] = buyables
      node['is_buyable'] = Array(buyables['result']).any?
    end

    def safe_id(id)
      raise InvalidIdError, 'invalid id' unless ID_PATTERN.match?(id.to_s)

      id
    end
  end
end
