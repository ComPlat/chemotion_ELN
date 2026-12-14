# frozen_string_literal: true

class Versioning::Serializers::ContainerSerializer < Versioning::Serializers::BaseSerializer
  # What a revert writes when the previous state had no content or hyperlinks: readers parse these sub-keys
  # whenever they exist, so a revert must not leave them as NULL.
  EMPTY_CONTENT = '{"ops":[{"insert":""}]}'
  EMPTY_HYPERLINKS = '[]'

  def self.call(record, name)
    new(record: record, name: name).call
  end

  def field_definitions
    {
      created_at: {
        label: 'Created at',
        kind: :date,
      },
      deleted_at: {
        label: 'Deleted',
        kind: :boolean,
        formatter: ->(_key, value) { value.present? },
        revert: %i[deleted_at],
        revertible_value_formatter: default_formatter,
      },
      name: {
        label: 'Name',
        revert: %i[name],
      },
      description: {
        label: 'Description',
        revert: %i[description],
      },
      extended_metadata: extended_metadata_field_definitions,
    }.with_indifferent_access
  end

  private

  def extended_metadata_field_definitions
    [
      content_field_definition,
      # buggy
      # {
      #   name: 'extended_metadata.index',
      #   label: 'Position',
      #   formatter: jsonb_formatter('index'),
      # },
      {
        name: 'extended_metadata.report',
        label: 'Add to Report',
        kind: :boolean,
        revert: %i[extended_metadata.report],
        formatter: ->(key, value) { jsonb_formatter('report').call(key, value) == 'true' },
      },
      {
        name: 'extended_metadata.status',
        label: 'Status',
        revert: %i[extended_metadata.status],
        formatter: jsonb_formatter('status'),
      },
      {
        name: 'extended_metadata.kind',
        label: 'Type',
        revert: %i[extended_metadata.kind],
        formatter: jsonb_formatter('kind'),
      },
      hyperlinks_field_definition,
      {
        name: 'extended_metadata.instrument',
        label: 'Instrument',
        revert: %i[extended_metadata.instrument],
        formatter: jsonb_formatter('instrument'),
      },
    ]
  end

  def content_field_definition
    {
      name: 'extended_metadata.content',
      label: 'Content',
      kind: :quill,
      formatter: lambda { |key, value|
        value = fix_malformed_value_formatter.call(key, value)
        content = jsonb_formatter('content').call(key, value) || '{}'
        content = parse_json(content) { |text| { 'ops' => [{ 'insert' => text }] } }
        normalize_quill_delta(content)
      },
      revert: %i[extended_metadata.content],
      revertible_value_formatter: lambda { |key, value|
        jsonb_formatter('content').call(key, value).presence || EMPTY_CONTENT
      },
    }
  end

  def hyperlinks_field_definition
    {
      name: 'extended_metadata.hyperlinks',
      label: 'Hyperlinks',
      formatter: lambda { |key, value|
        result = jsonb_formatter('hyperlinks').call(key, value)
        return '' if result.blank?

        parse_json(result) { |text| [text] }.join("\n")
      },
      revert: %i[extended_metadata.hyperlinks],
      revertible_value_formatter: lambda { |key, value|
        jsonb_formatter('hyperlinks').call(key, value).presence || EMPTY_HYPERLINKS
      },
    }
  end

  # The hstore keeps what PUT /containers was sent: a value stored as plain text instead of JSON is given by the
  # block, as ContainerEntity reads it.
  def parse_json(value)
    JSON.parse(value)
  rescue JSON::ParserError
    yield value
  end
end
