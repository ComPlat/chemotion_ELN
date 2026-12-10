# frozen_string_literal: true

module Usecases
  module Containers
    # Handles spectra comparison container updates (dataset + combined image) when
    # `analyses_compared` changes. Extracted to keep `UpdateDatamodel` within RuboCop limits.
    class ComparisonDatamodelSupport
      IMAGE_EXTENSIONS = %w[.png .jpg .jpeg .gif .tif .tiff .svg].freeze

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

        # True when the comparison's generated dataset holds exactly the listed spectra, so there is
        # nothing to regenerate. A subset (spectra removed) or superset (spectra added) is regenerated.
        def analyses_already_in_same_dataset?(container, analyses_compared)
          file_ids = analyses_compared.filter_map { |e| Integer(e.dig('file', 'id').to_s, exception: false) }
          return false if file_ids.empty?

          spectra_by_dataset = generated_spectra_ids_by_dataset(container)
          spectra_by_dataset.size == 1 && spectra_by_dataset.values.first.sort == file_ids.uniq.sort
        end

        def generated_spectra_ids_by_dataset(container)
          Attachment.where(attachable_type: 'Container',
                           attachable_id: container.children.where(container_type: 'dataset').select(:id))
                    .pluck(:id, :attachable_id, :filename)
                    .reject { |_, _, filename| IMAGE_EXTENSIONS.include?(File.extname(filename.to_s).downcase) }
                    .group_by { |_, dataset_id, _| dataset_id }
                    .transform_values { |rows| rows.map(&:first) }
        end
        private :generated_spectra_ids_by_dataset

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

        # Removes the datasets with their copies and combined images; destroying a container alone
        # leaves its attachments and their files in place.
        def remove_generated_datasets!(datasets)
          datasets.each do |dataset|
            dataset.attachments.destroy_all
            dataset.destroy!
          end
        end
        private :remove_generated_datasets!

        def generate_comparison_dataset!(container, analyses_compared, current_user:) # rubocop:disable Metrics/AbcSize, Metrics/MethodLength
          list_file = []
          list_file_names = []
          combined_image_filename = 'combined_image.png'
          sources = comparable_sources(container, analyses_compared, current_user)

          # A comparison container holds exactly one generated dataset at a time. The previous one
          # is removed once the new copies exist, as they may be made from its files.
          previous_datasets = container.children.where(container_type: 'dataset').to_a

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

          remove_generated_datasets!(previous_datasets)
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
