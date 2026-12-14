# frozen_string_literal: true

module Usecases
  module Search
    class AllElementsSearch
      def initialize(term:, collection_id:, user:)
        @term = term
        @collection_id = collection_id
        @user = user
        @pg_elements =
          %w[sample reaction screen wellplate sequence_based_macromolecule_sample device_description cell_line]
      end

      def search_by_substring
        name_matches = PgSearch::Document.where(searchable_type: 'Sample',
                                                searchable_id: Sample.by_molecule_name(@term))
        documents = QuickSearch.with_molecule_name_matches(PgSearch.multisearch(@term), name_matches)
        Results.new(documents, collection_id: @collection_id)
               .by_collection_id(@collection_id, @user, @pg_elements)
      end

      class Results
        attr_reader :results

        def initialize(results, collection_id:)
          raise ArgumentError, 'collection_id must be present' if collection_id.blank?

          @results = results
          @collection_id = collection_id
        end

        def first
          Results.new(@results.first, collection_id: @collection_id)
        end

        delegate :empty?, to: :@results

        def by_collection_id(collection_id, user, pg_elements)
          types = (prof = user&.profile&.data) ? prof.fetch('layout', {}).keys & pg_elements : pg_elements
          types.push('element')

          query = types.map do |type|
            "(#{searchable_type_for_query(type)} AND searchable_id IN (" \
              "SELECT #{type_id(type)} FROM #{collections_by_type(type)} " \
              'WHERE collection_id = :collection_id AND deleted_at IS NULL))'
          end
          query.concat(material_collection_queries(types, collection_id))

          @results = @results.where(query.join(' OR '), collection_id: collection_id)
          Results.new(@results, collection_id: collection_id)
        end

        def searchable_type_for_query(type)
          searchable_type = type == 'cell_line' ? 'CelllineSample' : type.camelize
          "searchable_type = '#{searchable_type}'"
        end

        def type_id(type)
          if type == 'cell_line'
            'cellline_sample_id'
          else
            "#{type}_id"
          end
        end

        def collections_by_type(type)
          if type == 'cell_line'
            'collections_celllines'
          else
            "collections_#{type.pluralize}"
          end
        end

        # def molecules_ids
        #   filter_results_ids_by_type('Molecule')
        # end

        def samples_ids
          filter_results_ids_by_type('Sample')
        end

        def reactions_ids
          filter_results_ids_by_type('Reaction')
        end

        def wellplates_ids
          filter_results_ids_by_type('Wellplate')
        end

        def screens_ids
          filter_results_ids_by_type('Screen')
        end

        def sequence_based_macromolecule_sample_ids
          sbmm_sample_ids = filter_results_ids_by_type('SequenceBasedMacromoleculeSample')
          sbmm_ids = filter_results_ids_by_type('SequenceBasedMacromolecule')
          sbmm_sample_ids_by_sbmm = []

          if sbmm_ids.present?
            sbmm_sample_ids_by_sbmm =
              SequenceBasedMacromoleculeSample.by_collection_id(@collection_id)
                                              .where(sequence_based_macromolecule_id: sbmm_ids, deleted_at: nil)
                                              .pluck(:id)
          end
          (sbmm_sample_ids + sbmm_sample_ids_by_sbmm).uniq
        end

        def device_description_ids
          filter_results_ids_by_type('DeviceDescription')
        end

        def cell_line_ids
          cell_line_sample_ids = filter_results_ids_by_type('CelllineSample')
          cell_line_material_ids = filter_results_ids_by_type('CelllineMaterial')
          sample_ids_by_material = []

          if cell_line_material_ids.present?
            sample_ids_by_material = CelllineSample.by_collection_id(@collection_id)
                                                   .where(cellline_material_id: cell_line_material_ids).pluck(:id)
          end
          (cell_line_sample_ids + sample_ids_by_material).uniq
        end

        def element_ids
          filter_results_ids_by_type('Element')
        end

        private

        def material_collection_queries(types, collection_id)
          queries = []
          if types.include?('sequence_based_macromolecule_sample')
            ids = SequenceBasedMacromoleculeSample.by_collection_id(collection_id)
                                                  .select(:sequence_based_macromolecule_id)
            queries << "(searchable_type = 'SequenceBasedMacromolecule' AND searchable_id IN (#{ids.to_sql}))"
          end
          if types.include?('cell_line')
            ids = CelllineSample.by_collection_id(collection_id).select(:cellline_material_id)
            queries << "(searchable_type = 'CelllineMaterial' AND searchable_id IN (#{ids.to_sql}))"
          end
          queries
        end

        def filter_results_by_type(type)
          @results.where(searchable_type: type).includes(:searchable)
        end

        def filter_results_ids_by_type(type)
          @results.where(searchable_type: type).pluck(:searchable_id)
        end
      end
    end
  end
end
