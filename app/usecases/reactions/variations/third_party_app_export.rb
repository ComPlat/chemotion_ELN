# frozen_string_literal: true

module Usecases
  module Reactions
    module Variations
      # Builds the reaction-variations JSON handed to a third-party app.
      class ThirdPartyAppExport
        MATERIAL_TYPES = %i[startingMaterials reactants products solvents].freeze

        # @param reaction [Reaction]
        # @param variation_uuids [Array<String>] the rows to export
        # @param sample_detail_level [Integer] the requesting user's sample detail level
        def initialize(reaction, variation_uuids, sample_detail_level:)
          @reaction = reaction
          @variation_uuids = variation_uuids
          @sample_detail_level = sample_detail_level
        end

        # Segment values are reaction-wide (one set per reaction), so they are exposed
        # once under +segment+ instead of being repeated on every variation row.
        # Labels are added after +represent+ so the shared aux entity, which every
        # reaction response uses, does not grow name/shortLabel keys.
        #
        # @return [Array<Hash>] the selected rows, each material's aux carrying +name+ and +shortLabel+
        def variations
          labels = sample_labels
          Entities::ReactionVariationEntity.represent(selected_rows, serializable: true).map do |variation|
            variation.delete(:segments)
            annotate_material_names!(variation, labels)
          end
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

        def selected_rows
          @reaction.variations
                   .select { |row| @variation_uuids.include?(row['uuid']) }
                   .map(&:deep_symbolize_keys)
        end

        # Labels the reaction's samples and its reactant sequence-based macromolecule samples.
        #
        # @return [Hash{String => Hash}] variations material key => labels
        def sample_labels
          labels = @reaction.samples.to_h { |sample| [sample.id.to_s, sample_label(sample)] }
          @reaction.reactant_sbmm_samples.each do |sbmm_sample|
            labels[ReactionVariationMaterialKeys.sbmm_key(sbmm_sample.id)] = sbmm_sample_label(sbmm_sample)
          end
          labels
        end

        # SequenceBasedMacromoleculeSampleEntity shows these fields at every detail level.
        def sbmm_sample_label(sbmm_sample)
          name = sbmm_sample.external_label.presence || sbmm_sample.name.presence
          { name: name || sbmm_sample.short_label, shortLabel: sbmm_sample.short_label }
        end

        # Sample#preferred_label, gated field by field like Entities::SampleEntity:
        # +external_label+ at any level, molecule names from 1, +short_label+ from 10.
        def sample_label(sample)
          short_label = sample.short_label if @sample_detail_level >= 10
          name = sample.external_label.presence
          if @sample_detail_level >= 1
            name ||= sample.molecule_name_hash[:label].presence || sample.molecule&.iupac_name.presence
          end
          { name: name || short_label, shortLabel: short_label }
        end

        def annotate_material_names!(row, labels)
          MATERIAL_TYPES.each do |material_type|
            row[material_type]&.each do |material_key, material|
              label = labels[material_key.to_s]
              next unless material[:aux] && label

              material[:aux][:name] = label[:name]
              material[:aux][:shortLabel] = label[:shortLabel]
            end
          end
          row
        end
      end
    end
  end
end
