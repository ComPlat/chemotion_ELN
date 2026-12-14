# frozen_string_literal: true

module QuillUtils
  # desc: convert quill delta ops to html or plain text
  # without_image: remove image inserts from quill ops string.
  #   Images are anyway discarded for plain text output
  def convert(content, without_image: false)
    # avoid spwaning a nodejs process if the content is empty
    return '' if blank_ops?(content)

    input = parse_input(content)
    input = filter_image(input) if without_image

    # prepare and convert input as file if input too large (`ulimit -s` is usually 8192)
    file = nil
    if input.to_s.size > 4000
      file = input_as_file(input)
      return new.convert_from_file(file.path)
    end

    new.convert(input)
  ensure
    file&.close!
  end

  # desc: whether the quill delta is visually empty (no text was ever typed), without spawning a
  # nodejs process. Kept public (unlike blank_ops?) for callers that only need the emptiness
  # check, e.g. deciding whether a content change is worth surfacing as a diff.
  # Structural rather than exact-match: every insert has to be a whitespace-only string, whatever its
  # attributes (a formatted but empty line, or a leading {"insert":""}). Embeds such as images count as content.
  def blank_content?(content)
    return true if blank_ops?(content)

    ops = delta_ops_array(content)
    ops.is_a?(Array) && ops.all? { |operation| blank_insert?(operation) }
  end

  private

  # desc: the ops array of a quill delta given as json string, hash or array; nil if it is none of these
  def delta_ops_array(content)
    ops = content.is_a?(String) ? JSON.parse(content) : content
    ops.is_a?(Hash) ? ops['ops'] : ops
  rescue JSON::ParserError
    nil
  end

  def blank_insert?(operation)
    operation.is_a?(Hash) && operation['insert'].is_a?(String) && operation['insert'].match?(/\A[[:space:]]*\z/)
  end

  # rubocop:disable Style/StringLiterals

  # desc: check for empty quill delta ops
  def blank_ops?(content)
    return true if content.blank?
    return true if [{ "ops" => [{ "insert" => "" }] }, { "ops" => [{ "insert" => "\n" }] }].include?(content)

    ["{\"ops\":[{\"insert\":\"\"}]}", "{\"ops\":[{\"insert\":\"\\n\"}]}"].include?(content)
  end

  # rubocop:enable Style/StringLiterals

  # desc: return the quill delta as string
  def parse_input(delta_ops)
    delta_ops = parse_json_or_text(delta_ops) if delta_ops.is_a?(String)
    delta_ops = case delta_ops.class.name
                when 'Array'
                  delta_ops.to_json
                when 'Hash', 'ActiveSupport::HashWithIndifferentAccess', 'Hashie::Mash'
                  delta_ops.fetch('ops', []).to_json
                else
                  '[]'
                end
    # remove blank inserts that can break the conversion
    delta_ops.gsub('{"insert":""},', '').gsub('{"insert":""}]', ']')
  end

  # desc: a string that is not JSON is plain text, not a delta
  def parse_json_or_text(string)
    JSON.parse(string)
  rescue JSON::ParserError
    [{ 'insert' => "#{string}\n" }]
  end

  # remove image inserts from quill ops string
  def filter_image(delta_string)
    delta_string.gsub(/\{"insert":\{"image":.*"\}\},/, '').gsub(/\{"insert":\{"image":.*"\}\}\]/, ']')
  end

  def input_as_file(input)
    temp = Tempfile.new('input', encoding: 'UTF-8')
    temp.write(input)
    temp.rewind
    temp
  end
end
