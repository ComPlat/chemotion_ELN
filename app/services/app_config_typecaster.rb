# frozen_string_literal: true

class AppConfigTypecaster
  attr_reader :type

  def initialize(type)
    @type = type
  end

  def cast(value) # rubocop:disable Metrics/CyclomaticComplexity
    return if value.nil?

    case type
    when 'JSON'     then cast_to_json(value)
    when 'Integer'  then cast_to_int(value)
    when 'Regexp'   then cast_to_regexp(value)
    when 'Array'    then cast_to_array(value)
    when 'String'   then value.to_s
    when 'Boolean'  then cast_to_boolean(value)
    else
      raise ArgumentError, "#{value} is not a #{type} or #{type} is not supported for typecasting"
    end
  end

  private

  def cast_to_json(value)
    return {} if value == ''
    return value.deep_symbolize_keys if value.is_a?(Hash)
    return cast_to_json(value.to_json) if value.is_a?(Array) # see comment on cast_to_array

    JSON.parse(value, symbolize_names: true)
  end

  def cast_to_int(value)
    Integer(value.to_s.strip, 10)
  end

  def cast_to_boolean(value) # rubocop:disable Naming/PredicateMethod
    value.to_s.strip == 'true'
  end

  def cast_to_array(value)
    return [] if value == ''

    # Defaults in app_config.yml include arrays of hashes, so arrays are parsed as JSON with symbolized keys.
    result = cast_to_json(value)
    raise ArgumentError, "Expected Array, got #{result.class}" unless result.is_a?(Array)

    result
  end

  def cast_to_regexp(value)
    return value if value.is_a?(Regexp)

    Regexp.new(value)
  end
end
