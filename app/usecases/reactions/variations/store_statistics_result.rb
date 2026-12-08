# frozen_string_literal: true

module Usecases
  module Reactions
    module Variations
      # Unpacks the result.zip POSTed by a statistics third-party app and attaches
      # its inner files to a dataset. Raises Zip::Error if the file is not a zip.
      class StoreStatisticsResult
        EXCEL_EXTENSIONS = %w[.xlsx .xls].freeze

        def initialize(dataset, zip_path, user)
          @dataset = dataset
          @zip_path = zip_path
          @user = user
          @plot_index = 0
        end

        # @return [Attachment, nil] the stored workbook, if the zip contained one
        def call
          excel = nil
          Zip::File.open(@zip_path) do |zip|
            zip.each do |entry|
              filename = target_filename(entry)
              next unless filename

              attachment = attach(entry, filename)
              excel = attachment if EXCEL_EXTENSIONS.include?(File.extname(filename))
            end
          end
          excel
        end

        private

        def target_filename(entry)
          return if entry.ftype == :directory

          extension = File.extname(entry.name).downcase
          case extension
          when *EXCEL_EXTENSIONS then "statistical_analysis#{extension}"
          when '.json' then 'variations_summary.json'
          when '.png' then "variations_plot_#{@plot_index += 1}.png"
          end
        end

        def attach(entry, filename)
          tempfile = Tempfile.new(['variations_result', File.extname(filename)])
          tempfile.binmode
          tempfile.write(entry.get_input_stream.read)
          tempfile.flush
          Attachment.create!(
            attachable: @dataset,
            created_by: @user.id,
            created_for: @user.id,
            filename: filename,
            file_path: tempfile.path,
          )
        ensure
          tempfile&.close
          tempfile&.unlink
        end
      end
    end
  end
end
