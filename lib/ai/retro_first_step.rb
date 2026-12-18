# frozen_string_literal: true

module Ai
  # Fallback for a retrosynthesis search that found no complete route: the best
  # single disconnections from ASKCOS, shaped like the tree-builder's trees so the
  # screen draws them unchanged. The starting materials are not checked for being buyable.
  module RetroFirstStep
    MAX_WAIT_SECONDS = 40
    MAX_OPTIONS = 5

    module_function

    # @param smiles [String] target SMILES
    # @param avoid [String, nil] SMILES that no option may contain
    # @return [Array<Hash>] one tree (or none) in the tree-builder's shape
    def trees(smiles, avoid: nil)
      options = fetch_options(smiles).reject { |option| option['smiles'].split('.').include?(avoid) }
      return [] if options.empty?

      [{ 'smiles' => smiles, 'children' => options.first(MAX_OPTIONS).map { |option| reaction(smiles, option) } }]
    rescue StandardError => e
      Rails.logger.error("[Ai::RetroFirstStep] #{e.class}: #{e.message}")
      []
    end

    def fetch_options(smiles)
      task = JSON.parse(InferenceClient.request(:post, '/api/v2/retro/', body: { target: smiles }).body)
      wait_for(task['task_id'])
    end

    def wait_for(task_id)
      deadline = Process.clock_gettime(Process::CLOCK_MONOTONIC) + MAX_WAIT_SECONDS
      while Process.clock_gettime(Process::CLOCK_MONOTONIC) < deadline
        task = InferenceClient.get_json("/api/v2/celery/task/#{ERB::Util.url_encode(task_id)}")
        return [] if task['failed']
        return Array(task['output']) if task['complete']

        sleep 1
      end
      []
    end

    def reaction(target, option)
      { 'smiles' => "#{option['smiles']}>>#{target}", 'precursor_smiles' => option['smiles'],
        'plausibility' => option['plausibility'], 'rank' => option['rank'], 'rms_molwt' => option['rms_molwt'],
        'necessary_reagent' => option['necessary_reagent'], 'tforms' => option['templates'],
        'is_reaction' => true, 'children' => option['smiles'].split('.').map { |precursor| leaf(precursor) } }
    end

    def leaf(smiles)
      { 'smiles' => smiles, 'ppg' => 0, 'terminal' => false, 'children' => [] }
    end
  end
end
