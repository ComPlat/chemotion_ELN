# frozen_string_literal: true

module Usecases
  module Containers
    # Handles spectra comparison container updates (dataset + combined image) when
    # `analyses_compared` changes. Extracted to keep `UpdateDatamodel` within RuboCop limits.
    class ComparisonDatamodelSupport
      class << self
        def parse_analyses_compared(raw)
          case raw
          when String
            begin
              JSON.parse(raw.gsub('=>', ':'))
            rescue StandardError
              nil
            end
          when Array
            raw
          end
        end

        def analyses_already_in_same_dataset?(container, analyses_compared)
          file_ids = analyses_compared.filter_map { |e| e.dig('file', 'id') }
          return false if file_ids.empty?

          first_dataset_id = nil
          file_ids.each do |fid|
            parent = dataset_child_parent_for_file(container, fid)
            return false unless parent

            if first_dataset_id.nil?
              first_dataset_id = parent.id
            elsif first_dataset_id != parent.id
              return false
            end
          end

          true
        end

        def dataset_child_parent_for_file(container, file_id)
          att = Attachment.find_by(id: file_id)
          return nil unless att&.attachable_type == 'Container'

          parent = Container.find_by(id: att.attachable_id)
          return nil unless parent && parent.container_type == 'dataset' && parent.parent_id == container.id

          parent
        end
        private :dataset_child_parent_for_file

        # Only spectra stored in the same element's containers that the user may read are compared.
        def comparable_sources(container, analyses_compared, current_user)
          ids = analyses_compared.filter_map { |e| e.dig('file', 'id') }
          root = container.root
          return {} if ids.empty? || root.nil?

          access = Usecases::Attachments::Access.new(current_user)
          Attachment.where(id: ids, attachable_type: 'Container').includes(:attachable)
                    .select { |att| in_tree?(att, root) && access.read?(att) }
                    .index_by(&:id)
        end

        def in_tree?(attachment, root)
          container = attachment.attachable
          container.present? && container.root == root
        end
        private :in_tree?

        def generate_comparison_dataset!(container, analyses_compared, current_user:) # rubocop:disable Metrics/AbcSize, Metrics/MethodLength
          list_file = []
          list_file_names = []
          combined_image_filename = 'combined_image.png'
          sources = comparable_sources(container, analyses_compared, current_user)

          # A comparison container holds exactly one generated dataset at a time. Regeneration
          # is triggered not just on first save but also when a spectrum is later added to an
          # already-generated comparison, so the previous dataset (and its combined image) must
          # be cleared here or it would linger as an orphaned duplicate child.
          container.children.where(container_type: 'dataset').destroy_all

          dataset_child = container.children.create(
            name: "Comparison #{Time.current.strftime('%Y-%m-%d %H:%M:%S')}",
            container_type: 'dataset',
          )
          target_id = dataset_child.id
          new_analyses_compared_list = []

          analyses_compared.each do |entry| # rubocop:disable Metrics/BlockLength
            attachment = sources[entry.dig('file', 'id')]
            next unless attachment

            base = File.basename(attachment.filename, '.*')
            base_no_compared = base.sub(/_compared_[0-9:-]+\z/, '')
            ts = Time.current.strftime('%Y-%m-%d-%H:%M:%S')
            new_filename = "#{base_no_compared}_compared_#{ts}#{File.extname(attachment.filename)}"

            original_path = attachment.abs_path
            next unless File.exist?(original_path)

            temp_file = Tempfile.new([base, File.extname(attachment.filename)])
            begin
              FileUtils.cp(original_path, temp_file.path)

              new_att = Attachment.new(
                filename: new_filename,
                created_by: current_user.id,
                created_for: current_user.id,
                attachable_type: 'Container',
                attachable_id: target_id,
                file_path: temp_file.path,
              )
              new_att.save!

              list_file_names << new_att.filename
              list_file << new_att.abs_path

              new_entry = entry.dup
              new_entry['file'] = { 'id' => new_att.id }
              new_entry['dataset'] = { 'id' => target_id }
              new_entry['analysis'] = { 'id' => target_id }
              new_analyses_compared_list << new_entry
            ensure
              temp_file.close
              temp_file.unlink
            end
          end

          container.extended_metadata['analyses_compared'] = new_analyses_compared_list
          # bulk update of JSON metadata; callbacks not required
          container.update_column(:extended_metadata, container.extended_metadata) # rubocop:disable Rails/SkipsModelValidations

          return if list_file.empty?

          _, image = Chemotion::Jcamp::CombineImg.combine(list_file, 0, list_file_names, nil)
          return if image.blank?

          old = Attachment.find_by(filename: combined_image_filename, attachable_id: target_id)
          old&.destroy!

          Attachment.create!(
            filename: combined_image_filename,
            created_by: current_user.id,
            created_for: current_user.id,
            file_path: image.path,
            attachable_type: 'Container',
            attachable_id: target_id,
            thumb: true,
          )
        end
      end
    end
  end
end
