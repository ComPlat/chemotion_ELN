# frozen_string_literal: true

require 'export_table'
require Rails.root.join('lib/chemotion/molfile_polymer_support')

module Export
  class ExportSdf < ExportTable
    # The same empty V2000 molfile the structure editors default to (see StructureEditorModal.js). An
    # MDL header is three lines -- title, program, comment -- before the counts line, so a reader that
    # indexes by line number rejects a shorter one. Already frozen by the magic comment above.
    EMPTY_MOLFILE = "\n  noname\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n"

    MOLFILE_END_TAG = 'M  END'

    EXCLUDED_COLUMNS = [
      'image', 'description', 'r description', 'molfile'
    ].freeze

    def initialize(**args)
      @t = args[:time] || Time.now.to_i
      @xfile = {}
    end

    def generate_sheet_with_samples(table, samples = nil, _columns_params = nil)
      @samples = samples
      return if samples.nil? # || samples.count.zero?

      generate_headers(table, EXCLUDED_COLUMNS)
      @xfile[table] = Tempfile.new(["#{table}s_#{@t}_", '.sdf'], encoding: 'utf-8')
      samples.each do |sample|
        filtered_sample = filter_with_permission_and_detail_level(sample)
        @xfile[table].write(filtered_sample) if filtered_sample
      end
      set_extension
    end

    def read
      return nil if @xfile.empty?

      file = stream_data
      file.rewind
      file.read
    end

    private

    def concatenate_data(sample, data, headers = @headers)
      headers.each do |column|
        next unless column

        raw_value = case column
                    when 'molarity'
                      "#{sample['molarity_value']} #{sample['molarity_unit']}"
                    when 'flash point'
                      sample['flash_point']
                    when 'refractive index'
                      sample['refractive_index']
                    when 'density'
                      "#{sample['density']} g/mL"
                    else
                      sample[header_key(column)]
                    end
        column_data = format_field(column, raw_value)
        data.concat(column_data)
      end
      data
    end

    # rubocop:disable-next Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
    def filter_with_permission_and_detail_level(sample)
      molfile = sdf_molfile_for(sample)

      if sample['is_shared'].in?(['f', false])
        data = validate_molfile(molfile)
        return nil unless data.presence

        if sample['molfile_version'] =~ /^(V2000).*T9/
          data = Chemotion::OpenBabelService.mofile_clear_coord_bonds(data, Regexp.last_match(1))
        end
        data = data.rstrip
        data += "\n"
        data = concatenate_data(sample, data)
      else
        # withhold top-secret samples that reach us only through a share (owner-set flag)
        return nil if sample['ts'].in?(['t', true])

        # return no data if molfile not allowed. dl_s is a MAX() over collection_shares and comes
        # back nil, not 0, when a share record never had its sample_detail_level set.
        return nil if sample['dl_s'].to_i.zero?

        data = validate_molfile(sdf_molfile_for(sample))
        return nil unless data.presence

        data = data.rstrip
        data += "\n"

        dl = sample['dl_wp'] || sample['dl_r'] || 0
        # NB: as of now , only dl 0 and 10 are implemented
        dl = 10 if dl.positive?
        headers = instance_variable_get("headers#{sample['dl_s']}#{dl}")
        data = concatenate_data(sample, data, headers)

      end
      data.concat("$$$$\n")
    end

    def sdf_molfile_for(sample)
      return sample['molfile'] if sample['molfile'].present?
      return EMPTY_MOLFILE if sample['source_type'] == 'sbmm'
      return EMPTY_MOLFILE if sample['decoupled'].in?(['t', true])

      nil
    end

    def extract_reference_values(raw_value)
      regex = /[\[\]()]/
      string = raw_value.gsub(regex, '')
      string.split(',').join(' - ')
    end

    def format_field(column, raw_value)
      field = column.gsub(/\s+/, '_').upcase
      reference_values = ['melting pt', 'boiling pt']
      flash_point = ['flash point', 'flash_point']
      sample_column =
        if reference_values.include?(column)
          extract_reference_values(raw_value)
        elsif column == 'solvent'
          extract_label_from_solvent_column(raw_value) || ''
        elsif flash_point.include?(column)
          flash_point_format(raw_value)
        else
          raw_value
        end
      value = validate_value(sample_column)
      ">  <#{field}>\n#{value}\n\n"
    end

    # Keep only the CTAB (up to and including "M  END") unless the molfile carries a populated
    # PolymersList block or a TextNode block, in which case the full molfile is kept including
    # those blocks and $$$$. An *empty* "> <PolymersList>" block is not preserved: Ketcher emits
    # one for ordinary structures, and exporting it would carry the tag to the importing instance.
    def validate_molfile(molfile)
      s = molfile.to_s
      # The editor ends these molfiles with its own "$$$$". Dropped, so the record goes on to the
      # data fields; kept, an import would read those fields as a record of their own.
      if Chemotion::MolfilePolymerSupport.has_polymer_or_textnode_blocks?(s)
        return s.rstrip.sub(/(?:\n\$\$\$\$\s*)+\z/, '').rstrip
      end

      idx = s.index(MOLFILE_END_TAG)
      return s unless idx

      s[0..(idx + MOLFILE_END_TAG.length - 1)].rstrip
    end

    def validate_value(value)
      return "_ #{value.strip}" if value.to_s.start_with?('>', '$', '<')

      value.to_s.strip
    end

    def set_extension
      @file_extension = @xfile.size == 1 ? 'sdf' : 'zip'
    end

    def stream_data
      return @xfile.first[1] if @xfile.size == 1

      Zip::OutputStream.write_buffer do |zip|
        @xfile.each_pair do |table, file|
          next unless file

          file.rewind
          zip.put_next_entry "#{table}s_#{@t}_.sdf"
          zip.write file.read
          file.close
          file.unlink
          @xfile[table] = nil
        end
      end
    end
  end
end
