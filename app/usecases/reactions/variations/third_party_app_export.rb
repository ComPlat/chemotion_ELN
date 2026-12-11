# frozen_string_literal: true

module Usecases
  module Reactions
    module Variations
      # Builds the reaction-variations JSON handed to a third-party app.
      #
      # A variation stores only what it changes about its reaction
      # (db/schemas/reaction_variations.schema.json). The rows handed out here carry its values
      # resolved against the reaction instead - the way the Variations tab shows them - in the layout
      # the third-party app reads, one entry per material position:
      #
      #   {
      #     id: 3, uuid: '…',
      #     properties: { temperature: { value: 25.0, unit: '°C' }, duration: { value: 2.0, unit: 'Hour(s)' } },
      #     metadata: { group: { group: 1, subgroup: 0 }, notes: '…', analyses: [] },
      #     startingMaterials: { '0' => { mass: { value: 1.2, unit: 'g' }, …, aux: { name: '…', shortLabel: '…' } } },
      #     reactants: { … }, solvents: { … }, products: { '0' => { …, yield: { value: 80.0, unit: '%' } } },
      #   }
      #
      # The material keys are positions, so the browser can name a column of its grid
      # (`startingMaterials.0.mass`, see ReactionVariationsOpenStats.js) without knowing the samples.
      class ThirdPartyAppExport
        # Key of a material group in the export, and the collection of the reaction it lines up with.
        MATERIAL_GROUPS = Reporter::Docx::DetailReaction::VARIATION_MATERIAL_GROUPS

        # @param reaction [Reaction]
        # @param variation_ids [Array<String>] the rows to export, by their `id`
        # @param user [User] the requesting user, whose detail levels apply to what is exported
        def initialize(reaction, variation_ids, user:)
          @reaction = reaction
          @variation_ids = Array(variation_ids).map(&:to_s)
          @user = user
        end

        # Segment values are reaction-wide (one set per reaction), so they are exposed once under
        # +segment+ instead of being repeated on every variation row.
        #
        # @return [Array<Hash>] the selected rows, in the reaction's order
        def variations
          records.select { |record| @variation_ids.include?(record[:id].to_s) }.map { |record| row(record) }
        end

        # Labimotion decides which segments/layers go into it and how their fields
        # are reduced; gem versions that predate Labimotion::ExportTpaSegments
        # contribute nothing.
        #
        # @return [Hash]
        def segment
          return {} unless defined?(Labimotion::ExportTpaSegments)

          Labimotion::ExportTpaSegments.call(@reaction)
        end

        private

        def detail_levels
          @detail_levels ||= ElementDetailLevelCalculator.new(user: @user, element: @reaction).detail_levels
        end

        # Serialized the way Reporter::Worker#extract hands reactions to the docx report, so the
        # user's detail levels for the reaction and its samples apply here too.
        def records
          serialized = Entities::ReactionReportEntity.new(
            @reaction, current_user: @user, detail_levels: detail_levels
          ).serializable_hash
          # rubocop:disable Style/OpenStructUse
          Reporter::Docx::DetailReaction.new(reaction: OpenStruct.new(serialized)).variation_records
          # rubocop:enable Style/OpenStructUse
        end

        def row(record)
          group, subgroup = record[:group_parts]
          {
            id: record[:idx],
            uuid: record[:id],
            properties: {
              temperature: record[:temperature_quantity],
              duration: record[:duration_quantity],
            },
            metadata: {
              group: { group: group, subgroup: subgroup },
              notes: record[:notes].to_s,
              analyses: record[:analyses],
            },
          }.merge(materials(record[:materials]))
        end

        def materials(materials)
          MATERIAL_GROUPS.to_h do |group, collection|
            entries = Array(materials[group]).each_with_index.to_h do |material, index|
              label = own_sample_labels[collection][index] || extra_label(material)
              [index.to_s, material(material, collection == :products).merge(aux: label)]
            end
            [group.to_sym, entries]
          end
        end

        # The labels of the reaction's own materials, by position - the position a variation's diff
        # addresses them by. Positions past them are materials only some variations have.
        def own_sample_labels
          @own_sample_labels ||= MATERIAL_GROUPS.values.index_with do |collection|
            @reaction.public_send(collection).map { |sample| sample_label(sample) }
          end
        end

        # Sample#preferred_label, gated field by field like Entities::SampleEntity:
        # +external_label+ at any level, molecule names from 1, +short_label+ from 10.
        def sample_label(sample)
          sample_detail_level = detail_levels[Sample]
          short_label = sample.short_label if sample_detail_level >= 10
          name = sample.external_label.presence
          if sample_detail_level >= 1
            name ||= sample.molecule_name_hash[:label].presence || sample.molecule&.iupac_name.presence
          end
          { name: name || short_label, shortLabel: short_label }
        end

        # A material only a variation has lives in that variation's diff, which the user sees in full.
        def extra_label(material)
          { name: material[:label].presence || material[:short_label], shortLabel: material[:short_label] }
        end

        def material(material, is_product)
          last = if is_product
                   { yield: { value: number(material[:yield_percent]), unit: '%' } }
                 else
                   { equivalent: { value: number(material[:equivalent]), unit: nil } }
                 end
          {
            mass: { value: number(material[:mass_g]), unit: 'g' },
            volume: { value: number(material[:volume_ml]), unit: 'ml' },
            amount: { value: number(material[:amount_mmol]), unit: 'mmol' },
            **last,
          }
        end

        # NaN and Infinity, e.g. an amount over a zero molecular weight, have no JSON form.
        def number(value)
          value.is_a?(Numeric) && value.to_f.finite? ? value : nil
        end
      end
    end
  end
end
