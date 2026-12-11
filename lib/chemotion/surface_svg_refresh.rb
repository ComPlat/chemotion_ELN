# frozen_string_literal: true

require 'csv'

module Chemotion
  # Draws the pictures of existing samples with shapes again. Nothing is deleted: the new picture is a new file,
  # and the log names the old one, so that .restore can bring it back.
  class SurfaceSvgRefresh
    Result = Struct.new(:sample_id, :status, :detail)

    LOG_HEADER = %w[sample_id old_file new_file].freeze
    BATCH_SIZE = 100

    class << self
      # Gives the samples in the log their old pictures back, unless they got another one since.
      #
      # @return [Array<Result>] :restored or :skipped
      def restore(log)
        CSV.read(log, headers: true).map do |row|
          samples = Sample.where(id: row['sample_id'], sample_svg_file: row['new_file'])
          restored = usable?(row['old_file']) && replace(samples, row['old_file']).positive?
          Result.new(row['sample_id'].to_i, restored ? :restored : :skipped, row['old_file'])
        end
      end

      # Callbacks would draw the picture again, and the sample itself does not change, so its date stays.
      #
      # @return [Integer] how many samples were still the expected one
      def replace(samples, file_name)
        samples.update_all(sample_svg_file: file_name) # rubocop:disable Rails/SkipsModelValidations
      end

      def path(file_name)
        Rails.public_path.join('images', 'samples', file_name)
      end

      private

      def usable?(file_name)
        file_name.blank? || (File.basename(file_name) == file_name && File.file?(path(file_name)))
      end
    end

    # @param samples [ActiveRecord::Relation]
    # @param log [Pathname, String] where a real run writes down the old and new files
    def initialize(samples, log:)
      @samples = samples.where("position('PolymersList'::bytea in molfile) > 0")
      @log = Pathname(log)
    end

    # @param apply [Boolean] false only reports what would change
    # @yieldparam result [Result] :current, :change, :failed or :skipped (saved by someone else meanwhile)
    def run(apply: false)
      @samples.find_each(batch_size: BATCH_SIZE) do |sample|
        next unless Chemotion::MolfilePolymerSupport.has_polymer_content?(sample.molfile)

        yield refresh(sample, apply)
      end
    end

    private

    def refresh(sample, apply)
      return Result.new(sample.id, :current) if current?(sample)

      svg = Chemotion::SurfaceSvgComposer.render!(sample.molfile)
      return Result.new(sample.id, :change) unless apply

      Result.new(sample.id, store(sample, svg) ? :change : :skipped)
    rescue StandardError => e
      Result.new(sample.id, :failed, "#{e.class}: #{e.message}")
    end

    def current?(sample)
      return false if sample.sample_svg_file.blank?

      path = self.class.path(File.basename(sample.sample_svg_file))
      File.file?(path) && Chemotion::SurfaceSvgComposer.current?(File.read(path), sample.molfile)
    end

    # The log comes before the change, so that a run that is interrupted can be undone as well.
    def store(sample, svg)
      name = "#{SecureRandom.hex(64)}.svg"
      path = self.class.path(name)
      File.write(path, svg)
      write_log(sample, name)
      stored = self.class.replace(unchanged(sample), name).positive?
    ensure
      FileUtils.rm_f(path) if path && !stored
    end

    def unchanged(sample)
      Sample.where(id: sample.id, sample_svg_file: sample.sample_svg_file, updated_at: sample.updated_at)
    end

    def write_log(sample, name)
      new_log = !@log.exist?
      CSV.open(@log, 'a') do |csv|
        csv << LOG_HEADER if new_log
        csv << [sample.id, sample.sample_svg_file, name]
      end
    end
  end
end
