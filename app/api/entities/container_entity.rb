# frozen_string_literal: true

module Entities
  class ContainerEntity < ApplicationEntity
    # dataset nodes, mof_cif nodes (a MOF sample's reference CIF, held directly without a
    # dataset) and analysis nodes used for spectra comparison
    EXPOSE_ATTACHMENTS = lambda { |object, _options|
      return true if %w[dataset mof_cif].include?(object.container_type)
      return false unless object.container_type == 'analysis'

      Entities::ContainerEntity.comparison_flag?(object.extended_metadata&.[]('is_comparison'))
    }.freeze

    expose(
      :id,
      :name,
      :container_type,
      :description,
      :extended_metadata,
    )
    expose :comparable_info, if: ->(object, _options) { object.container_type == 'analysis' }

    expose :attachments, using: 'Entities::AttachmentEntity', if: EXPOSE_ATTACHMENTS
    expose :code_log, using: 'Entities::CodeLogEntity', if: ->(object, _options) { object.container_type == 'analysis' }
    expose :children, using: 'Entities::ContainerEntity', unless: lambda { |object, _options|
      object.container_type == 'dataset'
    }
    expose :dataset, using: 'Labimotion::DatasetEntity', if: ->(object, _options) { object.container_type == 'dataset' }

    def self.comparison_flag?(value)
      [true, 'true'].include?(value)
    end

    def extended_metadata
      return unless object.extended_metadata

      build_extended_metadata_hash
    end

    private

    def build_extended_metadata_hash
      ext_meta = object.extended_metadata
      report = ext_meta['report'] == 'true' || ext_meta == 'true'

      {}.tap do |metadata|
        fill_core_metadata_fields(metadata, ext_meta, report)
        assign_parsed_json_field(metadata, :content, ext_meta['content'])
        assign_parsed_json_field(metadata, :hyperlinks, ext_meta['hyperlinks'])
        assign_general_description_field(metadata, ext_meta)
        if ext_meta['is_comparison'].present?
          metadata[:is_comparison] = self.class.comparison_flag?(ext_meta['is_comparison'])
        end
        assign_analyses_compared_field(metadata, ext_meta)
      end
    end

    def fill_core_metadata_fields(metadata, ext_meta, report)
      metadata[:report] = report
      metadata[:status] = ext_meta['status']
      metadata[:kind] = ext_meta['kind']
      metadata[:kind_ontology] = ext_meta['kind_ontology'] if ext_meta['kind_ontology'].present?
      metadata[:index] = ext_meta['index']
      metadata[:instrument] = ext_meta['instrument']
      metadata[:preferred_thumbnail] = ext_meta['preferred_thumbnail']
    end

    def assign_parsed_json_field(metadata, key, raw)
      return if raw.blank?

      metadata[key] = JSON.parse(raw)
    end

    def assign_general_description_field(metadata, ext_meta)
      return unless ext_meta && ext_meta['general_description'].present?

      general_desc = ext_meta['general_description']
      metadata[:general_description] = if general_desc.is_a?(String)
                                         begin
                                           JSON.parse(general_desc)
                                         rescue JSON::ParserError
                                           general_desc
                                         end
                                       else
                                         general_desc
                                       end
    end

    def assign_analyses_compared_field(metadata, ext_meta)
      return if ext_meta['analyses_compared'].blank?

      raw_ac = ext_meta['analyses_compared']
      metadata[:analyses_compared] = parse_analyses_compared_raw(raw_ac)
    end

    def parse_analyses_compared_raw(raw_ac)
      if raw_ac.is_a?(String)
        begin
          JSON.parse(raw_ac.gsub('=>', ':').gsub(/\bnil\b/, 'null'))
        rescue StandardError
          []
        end
      else
        raw_ac
      end
    end

    def comparable_info
      return unless object.container_type == 'analysis'

      is_comparison = comparison_flag_true?
      ext_meta = object.extended_metadata
      return default_comparable_info(is_comparison) if ext_meta.blank? || ext_meta['analyses_compared'].blank?

      build_comparable_info_from_compared(is_comparison)
    end

    def comparison_flag_true?
      self.class.comparison_flag?(object.extended_metadata&.[]('is_comparison'))
    end

    def default_comparable_info(is_comparison)
      {
        is_comparison: is_comparison,
        list_attachments: [],
        list_dataset: [],
        list_analyses: [],
        layout: '',
      }
    end

    def build_comparable_info_from_compared(is_comparison)
      analyses_compared = parse_analyses_compared_raw(object.extended_metadata['analyses_compared'])
      analyses_compared = [] unless analyses_compared.is_a?(Array)
      attachments, containers = compared_records(analyses_compared)

      {
        is_comparison: is_comparison,
        list_attachments: analyses_compared.filter_map { |e| attachments[compared_id(e, 'file')] },
        list_dataset: analyses_compared.map { |e| containers[compared_id(e, 'dataset')] },
        list_analyses: analyses_compared.map { |e| containers[compared_id(e, 'analysis')] },
        layout: (analyses_compared.last.is_a?(Hash) && analyses_compared.last['layout']) || '',
      }
    end

    # Summaries of the compared files and their containers, looked up only within this element's
    # container tree and keyed by id.
    def compared_records(analyses_compared)
      tree_ids = object.root.self_and_descendant_ids
      file_ids = analyses_compared.filter_map { |e| compared_id(e, 'file') }
      container_ids = analyses_compared.flat_map { |e| [compared_id(e, 'dataset'), compared_id(e, 'analysis')] }.compact

      attachments = Attachment.where(id: file_ids, attachable_type: 'Container', attachable_id: tree_ids)
                              .to_h { |att| [att.id, { id: att.id, filename: att.filename }] }
      containers = Container.where(id: container_ids & tree_ids)
                            .to_h { |con| [con.id, { id: con.id, name: con.name }] }
      [attachments, containers]
    end

    def compared_id(entry, key)
      ref = entry[key] if entry.is_a?(Hash)
      Integer(ref['id'].to_s, exception: false) if ref.is_a?(Hash)
    end
  end
end
