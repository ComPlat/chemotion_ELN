# frozen_string_literal: true

module Usecases
  module Reactions
    module Variations
      # Unpacks the +result.zip+ POSTed by a statistics third-party app into a new
      # "Statistical Analysis" analysis. The archive is validated before anything
      # is created, and the analysis is only kept if every file could be attached.
      class StoreStatisticsResult
        class InvalidResult < StandardError; end

        ANALYSIS_NAME = 'Statistical Analysis'
        SUMMARY_FILENAME = 'variations_summary.json'
        EXCEL_EXTENSIONS = %w[.xlsx .xls].freeze
        MAX_ENTRIES = 100
        PATH_STEPS = %w[. ..].freeze
        # The messages Attachment#attach_file and #check_file_size raise for size and quota limits.
        ATTACHMENT_LIMIT_ERROR = /\AFile to large\z|\AUser quota exceeded\z|cannot be uploaded/.freeze

        attr_reader :dataset, :excel

        # @param analyses_container [Container] the reaction's analyses container
        # @param zip_path [String]
        # @param user [User] the user the attachments are created by and for
        def initialize(analyses_container, zip_path, user)
          @analyses_container = analyses_container
          @zip_path = zip_path
          @user = user
        end

        # @return [self] with +dataset+ and, if the archive held a workbook, +excel+ set
        # @raise [Zip::Error] if the file is not a zip
        # @raise [InvalidResult] if the archive is rejected or a file cannot be attached
        def call
          Zip::File.open(@zip_path) { |zip| store(result_entries(zip)) }
          self
        end

        private

        def store(entries)
          @attachments = []
          ActiveRecord::Base.transaction do
            @dataset = @analyses_container.create_analysis_with_dataset!(name: ANALYSIS_NAME)
            entries.each do |entry, filename|
              attachment = attach(entry, filename)
              @excel = attachment if EXCEL_EXTENSIONS.include?(File.extname(filename))
            end
          end
        rescue StandardError
          remove_stored_files
          raise
        end

        # The rollback only removes the rows: Shrine has already written each file, and its
        # derivatives, to the store, including the one whose attach_file raised.
        def remove_stored_files
          @attachments.each do |attachment|
            attachment.attachment_attacher.destroy if attachment.attachment_attacher.attached?
          end
        end

        def max_bytes
          Rails.configuration.shrine_storage.maximum_size * 1024 * 1024
        end

        # The declared sizes are checked up front; rubyzip's +validate_entry_sizes+
        # raises Zip::EntrySizeError if an entry inflates past its declared size.
        def result_entries(zip)
          files = zip.entries.reject { |entry| entry.ftype == :directory }
          check_limits!(files)
          entries = named_entries(files)
          raise InvalidResult, 'Result archive contains no xlsx, json or png file' if entries.empty?

          entries
        end

        def check_limits!(files)
          raise InvalidResult, "Result archive has more than #{MAX_ENTRIES} entries" if files.size > MAX_ENTRIES
          raise InvalidResult, 'Result archive is larger than allowed' if files.sum(&:size) > max_bytes
        end

        # Skips macOS metadata (+__MACOSX/+, +._*+), which would otherwise be stored as another
        # +variations_summary.json+ that does not parse.
        def named_entries(files)
          plot_index = 0
          files.reject { |entry| hidden_entry?(entry) }.filter_map do |entry|
            filename = target_filename(entry, plot_index)
            plot_index += 1 if filename&.end_with?('.png')
            [entry, filename] if filename
          end
        end

        # A +./+ or +../+ segment is a path step, not a hidden file.
        def hidden_entry?(entry)
          entry.name.split('/').any? do |part|
            part == '__MACOSX' || (part.start_with?('.') && PATH_STEPS.exclude?(part))
          end
        end

        def target_filename(entry, plot_index)
          extension = File.extname(entry.name).downcase
          case extension
          when *EXCEL_EXTENSIONS then "statistical_analysis#{extension}"
          when '.json' then SUMMARY_FILENAME
          when '.png' then "variations_plot_#{plot_index + 1}.png"
          end
        end

        def attach(entry, filename)
          tempfile = Tempfile.new(['variations_result', File.extname(filename)])
          tempfile.binmode
          entry.get_input_stream { |io| IO.copy_stream(io, tempfile) }
          tempfile.flush
          attachment = Attachment.new(
            attachable: @dataset,
            created_by: @user.id,
            created_for: @user.id,
            filename: filename,
            file_path: tempfile.path,
          )
          @attachments << attachment
          attachment.save!
          attachment
        # Attachment#attach_file / #check_file_size signal size and quota limits with plain
        # RuntimeErrors; any other RuntimeError is a fault, not a rejected archive.
        rescue RuntimeError => e
          raise unless e.message.match?(ATTACHMENT_LIMIT_ERROR)

          raise InvalidResult, e.message
        ensure
          tempfile&.close
          tempfile&.unlink
        end
      end
    end
  end
end
