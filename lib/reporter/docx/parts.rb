# frozen_string_literal: true

require 'tempfile'
require 'zip'

module Reporter
  module Docx
    class Parts
      class MemoryLimitExceeded < StandardError; end

      def self.rss_kb
        status = File.exist?('/proc/self/status') && File.read('/proc/self/status')[/^VmRSS:\s+(\d+)/, 1]
        Integer(status || IO.popen(['ps', '-o', 'rss=', '-p', Process.pid.to_s], &:read))
      end

      def initialize
        @size = positive_setting('REPORT_DOCX_CHUNK_SIZE', 10)
        @budget_kb = positive_setting('REPORT_MAX_RSS_GROWTH_MB', 1400) * 1024
        # Workers are long-lived and rarely return memory to the OS, so only growth
        # during this report counts against the budget.
        @baseline_kb = self.class.rss_kb
      end

      def write(tags, name, path)
        if tags.size <= @size
          yield tags, path
          return :docx
        end

        slices = tags.each_slice(@size)
        Zip::OutputStream.open(path) do |zip|
          slices.with_index(1) do |slice, number|
            check_memory! if number > 1
            Tempfile.create('report-part') do |part|
              yield slice, part.path
              zip.put_next_entry(part_name(name, number, slices.size))
              IO.copy_stream(part.path, zip)
            end
            GC.start
          end
        end
        :zip
      end

      def check_memory!
        return if self.class.rss_kb - @baseline_kb <= @budget_kb

        raise MemoryLimitExceeded, 'Report too large; please select fewer items.'
      end

      private

      def part_name(name, number, total)
        width = [2, total.to_s.size].max
        basename = File.basename(name.tr('\\', '/')).delete("\0")
        "#{basename}_part#{number.to_s.rjust(width, '0')}-of-#{total.to_s.rjust(width, '0')}.docx"
      end

      def positive_setting(key, default)
        value = Integer(ENV.fetch(key, default))
        raise ArgumentError, "#{key} must be positive" unless value.positive?

        value
      end
    end
  end
end
