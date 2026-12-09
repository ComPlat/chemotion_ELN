# frozen_string_literal: true

module Reporter
  class WorkerSi < Worker
    private

    def substance(objects, offsets)
      reactions, procedures = prism(objects)
      options = { img_format: 'png', font_family: 'Times New Roman', template: 'supporting_information',
                  mol_serials: @mol_serials }
      {
        contents: contents(reactions, offsets, :contents, **options),
        procedures: contents(procedures, offsets, :procedures, **options,
                             configs: @configs.merge(whole_diagram: true, product_diagram: false)),
        spl_settings: @spl_settings,
        rxn_settings: @rxn_settings,
        si_rxn_settings: @si_rxn_settings,
        configs: @configs,
      }
    end
  end
end
