# frozen_string_literal: true

# rubocop:disable Metrics/AbcSize,Metrics/MethodLength,Metrics/BlockLength,Metrics/PerceivedComplexity,Metrics/CyclomaticComplexity, Layout/LineLength

require 'json'
require Rails.root.join('lib/chemotion/molfile_polymer_support')

module Import
  class ImportCollections # rubocop:disable Metrics/ClassLength
    attr_reader :log_file_path

    # Labels of collections created in this import (from import_collections or gate).
    def created_collection_labels
      return [] unless @instances.key?('Collection')

      @instances['Collection'].values.filter_map(&:label).sort
    end

    # rubocop:disable Style/OptionalBooleanParameter , Metrics/ParameterLists
    def initialize(att, current_user_id, gate = false, col_id = nil, origin = nil, logger = nil)
      @att = att
      @current_user_id = current_user_id
      @gt = gate
      @origin = origin
      @data = nil
      @instances = {}
      @attachments = []
      @col_id = col_id
      @col_all = Collection.get_all_collection_for_user(current_user_id)
      @tmp_dir = Dir.mktmpdir
      @logger, @log_file_path = initialize_logger(logger)
    end
    # rubocop:enable Style/OptionalBooleanParameter , Metrics/ParameterLists

    def execute
      extract
      import
    ensure
      cleanup
    end

    def extract
      attachments = []
      att = Tempfile.new(encoding: 'ascii-8bit')
      att.write(@att.read_file)
      att.rewind

      Zip::File.open(att.path) do |zip_file|
        # Handle entries one by one
        zip_file.each do |entry|
          # do nothing for directory entry
          next if entry.ftype == :directory

          entry_name = entry.name
          case entry_name
          when 'export.json'
            data = entry.get_input_stream.read.force_encoding('UTF-8')
            @data = JSON.parse(data)
          when %r{attachments/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})}
            data = entry.get_input_stream.read.force_encoding('UTF-8')
            file_name = entry_name.sub('attachments/', '')
            attachment = Attachment.new(
              transferred: true,
              con_state: Labimotion::ConState::NONE,
              created_by: @current_user_id,
              created_for: @current_user_id,
              key: SecureRandom.uuid,
              filename: file_name,
            )

            begin
              tmp = Tempfile.new(file_name)
              tmp.write(data)
              tmp.rewind

              attachment.file_path = tmp.path
              attachment.save!

              import_annotation(zip_file, entry, attachment)
              attachments << attachment
            ensure
              tmp.close
              tmp.unlink # deletes the temp file
            end
          when %r{^images/(samples|reactions|molecules|research_plans)/(\w{1,128}\.\w{1,4})}
            # write data to tmp dir with the same path
            path = File.join(@tmp_dir, entry_name)
            FileUtils.mkdir_p(File.dirname(path))
            # Zip::Entry#extract's block is an exists? gate, not a copy step (see rubyzip's
            # Entry#create_file: `yield(self, dest_path)`, block truthy => overwrite) — it is not
            # given IO objects, so the previous `IO.copy_stream(src, dest)` here would have raised
            # TypeError had it ever actually run. In practice it never did: Zip::EntrySet is
            # Hash-backed, so two same-named entries (e.g. two samples sharing a molecule, each
            # exported via fetch_image('molecules', ...)) collapse to one on read and this
            # exists-already branch is unreachable. Kept as an explicit always-overwrite for the
            # same reason the original line existed, without the wrong argument assumption.
            entry.extract(path) { true }
          end
        end
      end
      update_researchplan_body(attachments)

      @attachments = attachments.map(&:id)
      attachments = []
      att.close!
    rescue StandardError => e
      # destroy created attachments, uploaded zip and tmp files if extraction fails
      attachments.map(&:destroy)
      cleanup
      raise e
    end

    def import
      started_at = Time.current
      @defer_pubchem_lookup = true
      ActiveRecord::Base.transaction do
        gate_collection if @gt == true
        import_collections if @gt == false
        import_samples
        import_residues
        # before the reaction links: a sample split for a further link copies its parent's chemical and components
        if @gt == false
          import_chemicals
          import_components
        end
        import_reactions
        import_reactions_samples
        import_elements

        if @gt == false
          import_wellplates
          import_wells
          import_research_plans
          import_screens
          Import::Helpers::CelllineImporter.new(@data, @current_user_id, @instances).execute
          Import::Helpers::SequenceBasedMacromoleculeSampleImporter.new(@data, @current_user_id, @instances).execute
          Import::Helpers::DeviceDescriptionImporter.new(@data, @current_user_id, @instances).execute
        end

        import_containers
        import_segments
        import_datasets
        Import::Helpers::DeviceDescriptionImporter.new(@data, @current_user_id, @instances).update_ontologies
        import_attachments
        import_literals
      end
      reprocess_reaction_svgs
    ensure
      Molecule.schedule_pubchem_lookup_since(started_at)
    end

    def import!
      import
    rescue StandardError => e
      # destroy created attachments if import fails
      Attachment.where(id: @attachments).destroy_all
      raise e
    ensure
      # destroy created uploaded zip and tmp files if extraction fails
      cleanup
    end

    # desc: to destroy uploaded zip and sweep image tmp files
    def cleanup
      # @att.destroy!
      FileUtils.rm_rf(@tmp_dir)
    end

    private

    def initialize_logger(logger = nil)
      return [logger, extract_log_path(logger)] if logger

      log_file = File.basename(generate_log_path)
      url = File.join(Rails.application.config.root_url, 'import_logs', log_file)
      [Logger.new(Rails.public_path.join('import_logs', log_file)), url]
    end

    def extract_log_path(logger)
      logger.instance_variable_get(:@logdev)&.filename
    end

    def generate_log_path
      # Create logs directory if it doesn't exist
      logs_dir = Rails.public_path.join('import_logs')
      FileUtils.mkdir_p(logs_dir)

      # Generate unique log filename
      timestamp = Time.current.strftime('%Y%m%d_%H%M%S')
      random_string = SecureRandom.hex(4)
      logs_dir.join("import_collections_#{timestamp}_#{random_string}.log")
    end

    def import_annotation(zip_file, entry, attachment)
      annotation_entry = zip_file.find_entry("#{entry.name}_annotation")
      return unless annotation_entry

      annotation_data = annotation_entry.get_input_stream.read.force_encoding('UTF-8')
      updater = Usecases::Attachments::Annotation::AnnotationUpdater.new
      updater.updated_annotated_string(annotation_data, attachment.id)
    end

    def import_collections
      @data.fetch('Collection', {}).each do |uuid, fields|
        # create the collection
        collection = Collection.create!(fields.slice(
          'label',
          'created_at',
          'updated_at',
        ).merge(
          user_id: @current_user_id,
          parent: fetch_ancestry('Collection', fields.fetch('ancestry')),
        ))

        # add collection to @instances map
        update_instances!(uuid, collection)
      end
      created_collection_labels
    end

    def gate_collection
      collection = Collection.find(@col_id)
      @uuid = nil
      @data.fetch('Collection', {}).each_key do |uuid|
        @uuid = uuid
      end
      update_instances!(@uuid, collection)
    end

    def fetch_bound(value)
      bounds = value.to_s.split(/\.{2,3}/)
      return nil if bounds.blank?

      lower = BigDecimal(bounds[0])
      upper = BigDecimal(bounds[1])
      if lower == -Float::INFINITY && upper == Float::INFINITY
        Range.new(-Float::INFINITY, Float::INFINITY, '()')
      else
        Range.new(lower, upper)
      end
    end

    def import_chemicals
      @data.fetch('Chemical', {}).each_value do |fields|
        sample = @instances.fetch('Sample').fetch(fields.fetch('sample_id'))
        next unless sample

        chemical = Chemical.create!(fields.slice(
          'cas',
          'chemical_data',
        ).merge(
          sample_id: sample&.id,
        ))
        chemical.save!
      end
    end

    def import_components
      components_data = @data.fetch('Component', {})

      return if components_data.empty?

      samples = @instances.fetch('Sample')

      components_data.each_value do |fields|
        sample = samples[fields['sample_id']]
        next unless sample

        Component.create!(
          fields.slice('name', 'position', 'component_properties')
                .merge(sample_id: sample.id),
        )
      end
    end

    def import_samples
      sort_data(@data.fetch('Sample', {})).each do |uuid, fields|
        # look for the molecule_name
        molecule_name_uuid = fields.fetch('molecule_name_id')
        if molecule_name_uuid.present?
          molecule_name_name = @data.fetch('MoleculeName').fetch(molecule_name_uuid).fetch('name')
        end

        # look for the molecule for this sample and add the molecule name
        # neither the Molecule or the MoleculeName are created if they already exist
        molfile = fields.fetch('molfile')

        # Check the associated Molecule for cano_smiles
        cano_smiles = nil
        if fields.fetch('molecule_id').present?
          molecule_uuid = fields.fetch('molecule_id')
          molecule_data = @data.fetch('Molecule', {}).fetch(molecule_uuid, {})
          cano_smiles = molecule_data.fetch('cano_smiles', nil) if molecule_data.present?
        end

        # Priority: molfile > cano_smiles > dummy (if decoupled and both blank)
        # A non-empty "> <PolymersList>" block means keep the full molfile and let
        # Molecule.svg_reprocess run, so polymers render via SvgRenderer.
        if molfile.present? && Chemotion::MolfilePolymerSupport.has_polymer_content?(molfile)
          molecule = find_or_create_molecule_for_polymer_molfile(molfile.to_s)
        end
        # Always use molfile if available (highest priority)
        if molfile.present?
          # CTAB-only for the Molecule lookup/store: molfile may still carry a (possibly-empty)
          # "> <PolymersList>"/"> <TextNode>" tag here (has_polymer_content? above decided this row
          # is NOT a polymer), and SvgRenderer must never see it or it re-triggers Indigo-first
          # rendering with polymer-specific options for an ordinary molecule. The Sample's own
          # molfile column is unaffected -- it is sliced from `fields` directly, further below.
          molecule ||= Molecule.find_or_create_by_molfile(
            Chemotion::MolfilePolymerSupport.keep_only_ctab(molfile), defer_pubchem_lookup: @defer_pubchem_lookup
          )
        end

        # Use cano_smiles if molfile is missing or invalid but cano_smiles is available
        if cano_smiles.present?
          molecule ||= Molecule.find_or_create_by_cano_smiles(cano_smiles, defer_pubchem_lookup: @defer_pubchem_lookup)
        end
        # Create dummy only for decoupled samples with no structure data
        molecule ||= Molecule.find_or_create_dummy if fields.fetch('decoupled', nil)

        unless (fields.fetch('decoupled', nil) && molfile.blank?) || molecule_name_name.blank?
          molecule.create_molecule_name_by_user(molecule_name_name, @current_user_id)
        end

        # get the molecule_name from the list of molecule names in molecule
        # this seems a bit cumbersome, but fits in with the methods of Molecule and MoleculeName
        unless fields.fetch('decoupled', nil) && molfile.blank?
          molecule_name = molecule.molecule_names.find_by(name: molecule_name_name)
        end

        # create the sample
        sample = Sample.create!(fields.slice(
          'name',
          'target_amount_value',
          'target_amount_unit',
          'description',
          'molfile',
          'molfile_version',
          'purity',
          'solvent',
          'impurities',
          'location',
          'is_top_secret',
          'dry_solvent',
          'external_label',
          'short_label',
          'real_amount_value',
          'real_amount_unit',
          'imported_readout',
          'identifier',
          'density',
          'xref',
          'stereo',
          'created_at',
          'updated_at',
          'decoupled',
          'molecular_mass',
          'sum_formula',
          'inventory_sample',
          'sample_type',
          'height',
          'width',
          'length',
          'diameter',
          'storage_condition',
          'material',
          'cspi',
          'shape',
          'sieve_fraction',
          'layer_thickness',
          'liquid_medium',
          'stabilizer',
          'sample_details',
        ).merge(
          sample_details: localize_sample_details(fields['sample_details']),
          created_by: @current_user_id,
          collections: fetch_many(
            'Collection', 'CollectionsSample', 'sample_id', 'collection_id', uuid
          ),
          molecule_name: molecule_name,
          sample_svg_file: fetch_image('samples', fields.fetch('sample_svg_file')),
          parent: fetch_ancestry('Sample', fields.fetch('ancestry')),
          melting_point: fetch_bound(fields.fetch('melting_point')),
          boiling_point: fetch_bound(fields.fetch('boiling_point')),
          molecule_id: molecule&.id,
        ))

        solvent_value = fields.slice('solvent')['solvent']
        if solvent_value.is_a? String
          solvent = Chemotion::SampleConst.solvents_smiles_options.find { |s| s[:label].include?(solvent_value) }
          if solvent.present?
            sample['solvent'] =
              [{ label: solvent[:value][:external_label], smiles: solvent[:value][:smiles], ratio: '100' }]
          end
        end

        # keep orig eln info
        if @gt == true
          et = sample.tag
          eln_info = {
            id: fields['id'],
            short_label: fields['short_label'],
            origin: @origin,
          }
          et.update!(
            taggable_data: (et.taggable_data || {}).merge(eln_info: eln_info),
          )
        end

        # add sample to the @instances map
        update_instances!(uuid, sample)
      end
    end

    def import_residues
      @data.fetch('Residue', {}).each do |uuid, fields|
        # create the sample
        residue = Residue.create!(fields.slice(
          'residue_type',
          'custom_info',
          'created_at',
          'updated_at',
        ).merge(
          sample: @instances.fetch('Sample').fetch(fields.fetch('sample_id')),
        ))

        # add reaction to the @instances map
        update_instances!(uuid, residue)
      end
    end

    def import_reactions
      sort_data(@data.fetch('Reaction', {})).each do |uuid, fields|
        if !fields.key?('concentration_mode') && fields.key?('use_reaction_volume')
          fields = fields.merge(
            'concentration_mode' => fields['use_reaction_volume'] ? 'reaction_volume' : 'solvents_only',
          )
        end
        reaction = Reaction.create!(fields.slice(
          'name',
          'description',
          'timestamp_start',
          'timestamp_stop',
          'observation',
          'purification',
          'dangerous_products',
          'conditions',
          'tlc_solvents',
          'tlc_description',
          'rf_value',
          'temperature',
          'environment',
          'status',
          'solvent',
          'short_label',
          'role',
          'rxno',
          'origin',
          'duration',
          'created_at',
          'updated_at',
          'vessel_size',
          'gaseous',
          'weight_percentage',
          'concentration_mode',
          'volume',
        ).merge(
          created_by: @current_user_id,
          collections: fetch_many(
            'Collection', 'CollectionsReaction', 'reaction_id', 'collection_id', uuid
          ),
        ))

        # add reaction to the @instances map
        update_instances!(uuid, reaction)

        # create the root container like with samples
        reaction.container = Container.create_root_container

        # overwrite with the image from the import, this needs to be at the end
        # because otherwise Reaction:update_svg_file! would create an empty image again
        reaction.reaction_svg_file = fetch_image('reactions', fields.fetch('reaction_svg_file'))

        # save the instance again
        reaction.save!
      end
    end

    def import_reactions_samples
      [
        ReactionsStartingMaterialSample,
        ReactionsSolventSample,
        ReactionsPurificationSolventSample,
        ReactionsReactantSample,
        ReactionsProductSample,
      ].each do |model|
        @data.fetch(model.name, {}).each do |uuid, fields|
          reaction = @instances.fetch('Reaction').fetch(fields.fetch('reaction_id'))
          sample = @instances.fetch('Sample').fetch(fields.fetch('sample_id'))
          # a sample belongs to one reaction in one role: a further link gets a sample of its own
          sample = sample_for_another_link(sample, reaction) if sample.reactions_samples.exists?

          # create the reactions_sample
          reactions_sample = model.create!(fields.slice(
            'reference',
            'equivalent',
            'position',
            'waste',
            'coefficient',
            'gas_type',
            'gas_phase_data',
            'conversion_rate',
            'weight_percentage_reference',
            'weight_percentage',
          ).merge(reaction: reaction, sample: sample))

          # add reactions_sample to the @instances map
          update_instances!(uuid, reactions_sample)
        end
      end
    end

    # A sample split from the given one, as the reaction editor creates it for a sample dropped
    # onto a reaction.
    def sample_for_another_link(sample, reaction)
      @current_user ||= User.find(@current_user_id)
      sample.create_subsample(@current_user, reaction.collections.pluck(:id), true, 'reaction')
    end

    def import_wellplates
      sort_data(@data.fetch('Wellplate', {})).each do |uuid, fields|
        # create the wellplate

        wellplate = Wellplate.create!(fields.slice(
          'name',
          'description',
          'short_label',
          'readout_titles',
          'created_at',
          'updated_at',
        ).merge(
          collections: fetch_many(
            'Collection', 'CollectionsWellplate', 'wellplate_id', 'collection_id', uuid
          ),
        ))

        if fields.key?('width') && fields.key?('height')
          wellplate.width = fields['width'].to_i
          wellplate.height = fields['height'].to_i
        end

        # create the root container like with samples
        wellplate.container = Container.create_root_container
        wellplate.save!

        # add reaction to the @instances map
        update_instances!(uuid, wellplate)
      end
    end

    def import_wells
      @data.fetch('Well', {}).each do |uuid, fields|
        # create the well
        well = Well.create!(fields.slice(
          'position_x',
          'position_y',
          'readouts',
          'label',
          'color_code',
          'additive',
          'created_at',
          'updated_at',
        ).merge(
          wellplate: @instances.fetch('Wellplate').fetch(fields.fetch('wellplate_id')),
          sample: @instances.dig('Sample', fields.fetch('sample_id')),
        ))

        # add reaction to the @instances map
        update_instances!(uuid, well)
      end
    end

    def import_screens
      sort_data(@data.fetch('Screen', {})).each do |uuid, fields|
        # create the screen
        screen = Screen.create!(fields.slice(
          'description',
          'ops',
          'name',
          'result',
          'collaborator',
          'conditions',
          'requirements',
          'created_at',
          'updated_at',
        ).merge(
          collections: fetch_many(
            'Collection', 'CollectionsScreen', 'screen_id', 'collection_id', uuid
          ),
          wellplates: fetch_many(
            'Wellplate', 'ScreensWellplate', 'screen_id', 'wellplate_id', uuid
          ),
          research_plans: fetch_many(
            'ResearchPlan', 'ResearchPlansScreen', 'screen_id', 'research_plan_id', uuid
          ),
        ))

        # create the root container like with samples
        screen.container = Container.create_root_container
        screen.save!

        # add reaction to the @instances map
        update_instances!(uuid, screen)
      end
    end

    def import_research_plans
      sort_data(@data.fetch('ResearchPlan', {})).each do |uuid, fields|
        fields['body'] = remap_research_plan_body_links(fields['body'], fields['name'])
        materialize_researchplan_ketcher_images(fields['body'])

        # create the research_plan
        research_plan = ResearchPlan.create!(fields.slice(
          'name',
          'description',
          'body',
          'created_at',
          'updated_at',
        ).merge(
          created_by: @current_user_id,
          collections: fetch_many(
            'Collection', 'CollectionsResearchPlan', 'research_plan_id', 'collection_id', uuid
          ),
        ))

        # add reaction to the @instances map
        update_instances!(uuid, research_plan)
      end
    end

    def import_containers
      @data.fetch('Container', {}).each do |uuid, fields|
        case fields.fetch('container_type')
        when 'root', nil
          # the root container was created when the containable was imported
          containable_type = fields.fetch('containable_type')
          containable_uuid = fields.fetch('containable_id')
          containable = @instances.dig(containable_type, containable_uuid)
          container = containable&.container
        when 'analyses'
          # get the analyses container from its parent (root) containers
          parent = @instances.fetch('Container').fetch(fields.fetch('parent_id'), nil)
          container = parent.children.where("container_type = 'analyses'")&.first if parent.present?
        else
          # get the parent container
          parent = @instances.fetch('Container').fetch(fields.fetch('parent_id'), nil)

          # create the container
          if parent.present?
            container = parent.children.create!(fields.slice(
                                                  'containable_type',
                                                  'name',
                                                  'container_type',
                                                  'description',
                                                  'extended_metadata',
                                                  'created_at',
                                                  'updated_at',
                                                ))
          end
        end
        # in any case, add container to the @instances map
        update_instances!(uuid, container)
      end
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
      raise
    end

    def import_attachments
      sort_data(@data.fetch('Attachment', {})).each do |uuid, fields|
        # get the attachable for this attachment
        attachable_type = fields.fetch('attachable_type', nil)
        attachable_uuid = fields.fetch('attachable_id')
        attachable = @instances.dig(attachable_type, attachable_uuid) if attachable_type.present?

        attachment = Attachment.where(
          'id IN (?) AND filename LIKE ? ',
          @attachments,
          "#{fields.fetch('identifier')}%",
        ).first

        if attachable.present? && attachment.present?
          # Check source field to determine transferred status
          source_value = @data['source'] || ''
          transferred_status = source_value != 'smart-add'

          # For ZIP files, reset aasm_state to allow processing if from smart-add
          aasm_state = if attachment.content_type == 'application/zip' && source_value == 'smart-add'
                         'queueing'
                       else
                         fields.fetch('aasm_state')
                       end

          if attachable_type == 'SequenceBasedMacromolecule' && attachable.attachments.present?
            attachment.destroy
          else
            attachment.update!(
              attachable: attachable,
              transferred: transferred_status,
              aasm_state: aasm_state,
              filename: fields.fetch('filename'),
              # checksum: fields.fetch('checksum'),
              # created_at: fields.fetch('created_at'),
              # updated_at: fields.fetch('updated_at')
            )
            select_device_image(attachable, attachable_uuid, attachment, fields) if attachable_type == 'DeviceDescription'
          end
        end
        # TODO: if attachment.checksum != fields.fetch('checksum')

        # add attachment to the @instances map
        update_instances!(uuid, attachment)
        # attachment.regenerate_thumbnail
      end
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
    end

    def select_device_image(device, device_uuid, attachment, fields)
      source_device = @data.fetch('DeviceDescription', {}).fetch(device_uuid, {})
      selected = if source_device.key?('device_image_identifier')
                   source_device['device_image_identifier'] == fields['identifier']
                 else
                   device.device_image_identifier.nil? && attachment.type_image?
                 end
      device.update!(device_image_identifier: attachment.identifier) if selected
    end

    def import_elements
      # rubocop:disable Performance/MethodObjectAsBlock
      Labimotion::Import.import_elements(@data, @instances, @attachments, @gt, @current_user_id, method(:fetch_many), &method(:update_instances!))
      # rubocop:enable Performance/MethodObjectAsBlock
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
    end

    def import_segments
      # rubocop:disable Performance/MethodObjectAsBlock
      Labimotion::Import.import_segments(@data, @instances, @attachments, @gt, @current_user_id, &method(:update_instances!))
      # rubocop:enable Performance/MethodObjectAsBlock
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
    end

    def import_datasets
      # rubocop:disable Performance/MethodObjectAsBlock
      Labimotion::Import.import_datasets(@data, @instances, @gt, @current_user_id, &method(:update_instances!))
      # rubocop:enable Performance/MethodObjectAsBlock
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
    end

    def import_literals
      @data.fetch('Literal', {}).each do |uuid, fields|
        # get the element for this literal
        element_type = fields.fetch('element_type')
        element_uuid = fields.fetch('element_id')
        element = @instances.fetch(element_type).fetch(element_uuid)

        # get the literature for this literal
        literature_uuid = fields.fetch('literature_id')
        literature_fields = @data.fetch('Literature').fetch(literature_uuid)

        # create the literature if it was not imported before
        begin
          literature =  @instances.fetch('Literature').fetch(literature_uuid)
        rescue KeyError => e # rubocop:disable Lint/UselessAssignment
          # create the literature
          literature = Literature.create!(literature_fields.slice(
                                            'title',
                                            'url',
                                            'refs',
                                            'doi',
                                            'created_at',
                                            'updated_at',
                                          ))

          # add literature to the @instances map
          update_instances!(literature_uuid, literature)
        end

        # create the literal
        literal = Literal.create!(
          fields.slice(
            'element_type',
            'category',
            'litype',
            'created_at',
            'updated_at',
          ).merge(
            user_id: @current_user_id,
            element: element,
            literature: literature,
          ),
        )

        # add literal to the @instances map
        update_instances!(uuid, literal)
      end
    end

    def reprocess_reaction_svgs
      return unless @instances.key?('Reaction')

      source_value = @data['source'] || ''
      return unless source_value == 'smart-add'

      @instances['Reaction'].each_value do |reaction|
        reaction.update_svg_file!
        reaction.save!
      rescue StandardError => e
        Rails.logger.error("Failed to reprocess SVG for reaction #{reaction.id}: #{e.message}")
        Rails.logger.error(e.backtrace)
      end
    end

    def fetch_ancestry(type, ancestry)
      return if ancestry == '/' || ancestry.blank?

      parents = ancestry.split('/')
      parent_uuid = parents[-1]
      @instances.dig(type, parent_uuid)
    end

    # read the image from the tmp dir/file
    # @param [String] element_type: the image category (samples, reactions, molecules, research_plans)
    # @param [String] image_file_name: the svg image file name
    # @return [String, nil] the svg image content or nil if the image file does not exist or is not an svg
    def fetch_image(element_type, image_file_name)
      tmp_file = Pathname.new(@tmp_dir).join("images/#{element_type}/#{image_file_name}")
      return nil unless File.exist?(tmp_file)

      svg = File.read(tmp_file)
      svg&.start_with?('<svg') ? svg : nil
    rescue StandardError => e
      Rails.logger.error e
    end

    def update_instances!(uuid, instance)
      return if instance.nil?

      if instance.respond_to?(:collections)
        instance.collections << @col_all unless @col_all.nil?
        instance.save!
      end

      type = instance.class.name
      @instances[type] = {} unless @instances.key?(type)

      @instances[type][uuid] = instance
    end

    # Follows a has_many relation to `foreign_type` through `association_type`
    def fetch_many(foreign_type, association_type, local_field, foreign_field, local_id)
      associations = []
      @data.fetch(association_type, {}).each_value do |fields|
        next unless fields.fetch(local_field) == local_id

        foreign_id = fields.fetch(foreign_field)
        instance = @instances.dig(foreign_type, foreign_id)
        associations << instance unless instance.nil?
      end
      associations
    end

    def update_researchplan_body(attachments)
      @data['ResearchPlan']&.each_value do |attr_value|
        image_fields = attr_value['body'].select { |i| i['type'] == 'image' }

        image_fields.each do |field|
          new_att = attachments.find { |i| i['filename'].include? field['value']['public_name'] }

          field['value']['public_name'] = new_att['identifier']
          field['value']['file_name'] = new_att['filename']
        rescue StandardError => _e
          log_unassociated_attachment(attr_value['name'], field)
        end
      end
    end

    # research plan bodies can embed links to other elements (type 'sample'/'reaction' fields holding a
    # 'sample_id'/'reaction_id'), rewritten to the exported uuid by Export::ExportCollections. Resolve
    # them to the newly created instance's id, mirroring the id remapping already done for other
    # associations (reactions_samples, wells, ...) via @instances. Must run after import_samples and
    # import_reactions have populated @instances. A link that can't be resolved (unknown uuid, or a raw
    # id left over from a zip exported before this remapping existed) is dropped rather than kept as-is
    # — otherwise it could coincidentally match an unrelated record on the importing system.
    def remap_research_plan_body_links(body, research_plan_name)
      return body if body.blank?

      body.reject { |field| unresolved_body_link?(field, research_plan_name) }
    end

    def unresolved_body_link?(field, research_plan_name)
      case field['type']
      when 'sample'
        drop_unless_remapped?(field, 'sample_id', 'Sample', research_plan_name)
      when 'reaction'
        drop_unless_remapped?(field, 'reaction_id', 'Reaction', research_plan_name)
      else
        false
      end
    end

    def drop_unless_remapped?(field, key, type, research_plan_name)
      old_ref = field.dig('value', key)
      # An unfilled placeholder (see ResearchPlan.js#addSampleField) carries no stale reference to
      # clean up — keep it as is, rather than treating it as unresolved and dropping it. Only ever
      # hit for zips exported before Export::ExportCollections handled this case itself.
      return false if old_ref.blank?

      new_instance = @instances.dig(type, old_ref)
      if new_instance.nil?
        # Every zip exported before Export::ExportCollections started remapping these links carries
        # a raw source-system id here that can never resolve against @instances — log it the same
        # way as an unassociated attachment (see #log_unassociated_attachment), so the user can see
        # what was silently removed and re-link it by hand, rather than it just vanishing.
        log_dropped_element_link(research_plan_name, type, old_ref)
        return true
      end

      field['value'][key] = new_instance.id
      false
    end

    def log_dropped_element_link(research_plan_name, type, old_ref)
      log_content = <<~LOG

        Research Plan: #{research_plan_name}
        #{type} reference: #{old_ref}
        Error: link could not be resolved against the imported data and was removed from the research plan
        ----------------------------------------

      LOG

      @logger.error(log_content)
    end

    # A research plan's 'ketcher' body field references its preview svg by bare filename, resolved by
    # the frontend as /images/research_plans/<svg_file> (not via the Attachment model). The export side
    # bundles that file into the zip under images/research_plans/ (see extract's zip-entry handling,
    # which lands it under @tmp_dir), but nothing previously copied it into the importing system's own
    # public/images/research_plans/ — so every ketcher preview, hand-drawn or synthesized, rendered as
    # a broken image after import. Must run before @tmp_dir is cleaned up (see #cleanup).
    def materialize_researchplan_ketcher_images(body)
      return if body.blank?

      body.each do |field|
        materialize_ketcher_svg(field.dig('value', 'svg_file')) if field['type'] == 'ketcher'
      end
    end

    def materialize_ketcher_svg(svg_file)
      return if svg_file.blank?

      # Guard against a crafted zip smuggling a path (e.g. '../../secrets') through svg_file: only a
      # bare filename identical to its own basename is accepted.
      filename = File.basename(svg_file.to_s)
      return if filename != svg_file || filename.match?(%r{\.\.|/|\\})

      target_path = Rails.public_path.join('images', 'research_plans', filename)
      return if File.file?(target_path)

      source_path = Pathname.new(@tmp_dir).join('images', 'research_plans', filename)
      return unless File.file?(source_path)

      FileUtils.mkdir_p(target_path.dirname)
      FileUtils.cp(source_path, target_path)
    end

    def log_unassociated_attachment(research_plan_name, field)
      log_content = <<~LOG

        Research Plan: #{research_plan_name}
        File Name: #{field.dig('value', 'file_name')}
        Error: Attachment not found
        ----------------------------------------

      LOG

      @logger.error(log_content)
    end

    # MOF building blocks cache this instance's molecule id and SVG name. Those
    # ids mean nothing on another instance, so look the molecule up again here.
    def localize_sample_details(details)
      fragments = details.is_a?(Hash) ? details.dig('mof', 'fragments') : nil
      return details unless fragments.is_a?(Array)

      details.merge('mof' => details['mof'].merge('fragments' => fragments.map { |frag| localize_mof_fragment(frag) }))
    end

    def localize_mof_fragment(fragment)
      return fragment unless fragment.is_a?(Hash)

      local = fragment.except('molecule_id', 'svg_file')
      smiles = fragment['cano_smiles'].presence || fragment['smiles'].presence
      molecule = smiles && Molecule.find_or_create_by_cano_smiles(smiles, defer_pubchem_lookup: @defer_pubchem_lookup)
      return local unless molecule

      local.merge('molecule_id' => molecule.id, 'svg_file' => molecule.molecule_svg_file)
    rescue StandardError => e
      Rails.logger.warn("MOF fragment #{smiles} could not be resolved on import: #{e.message}")
      local
    end

    # When molfile has > <PolymersList>, find or create molecule and reprocess SVG so SvgRenderer can inject polymer images.
    # Mirrors logic in Import::ImportSamples#get_data_from_molfile.
    # @return [Molecule, nil] the molecule or nil if cleaned molfile is blank
    def find_or_create_molecule_for_polymer_molfile(raw_molfile)
      Import::PolymerMoleculeResolver.call(raw_molfile, defer_pubchem_lookup: @defer_pubchem_lookup, unescape_octal: false).molecule
    end

    # Sort records by created_at timestamp
    # @param [Hash] records: the records to sort
    # @return [Hash] the sorted records
    # @note: expect a hash with structure { uuid => { created_at: timestamp, ... }, ... }
    #   with created_at being an ISO8601 string
    def sort_data(records)
      records.sort_by { |_, v| v[:created_at] }.to_h
    rescue StandardError => e
      Rails.logger.error(e.backtrace)
      records
    end
  end
end
# rubocop:enable Metrics/AbcSize,Metrics/MethodLength,Metrics/BlockLength,Metrics/PerceivedComplexity,Metrics/CyclomaticComplexity, Layout/LineLength
