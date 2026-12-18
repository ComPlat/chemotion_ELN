# frozen_string_literal: true

class MoveDeviceDescriptionSegmentsToDetailsTab < ActiveRecord::Migration[6.1]
  NESTED = "jsonb_typeof(metadata -> 'element') = 'object'"
  OWN_TAB = "((#{NESTED} AND COALESCE(metadata -> 'element' ->> 'tab', '') = '') " \
            "OR (NOT COALESCE(#{NESTED}, false) AND COALESCE(metadata -> 'is_properties', 'false'::jsonb) " \
            "IN ('false'::jsonb, 'null'::jsonb, '\"\"'::jsonb, '0'::jsonb)))"
  DETAIL_TAB = "metadata -> 'element' ->> 'tab' = 'detail'"

  def up
    set_tab(OWN_TAB, 'detail')
  end

  def down
    set_tab(DETAIL_TAB, '')
  end

  private

  def set_tab(condition, tab)
    element = "(CASE WHEN #{NESTED} THEN metadata -> 'element' ELSE '{\"type\": \"\"}'::jsonb END) " \
              "|| jsonb_build_object('tab', '#{tab}')"
    execute(<<~SQL.squish)
      UPDATE segment_klasses_revisions SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{element}', #{element})
      WHERE segment_klass_id IN (#{device_description_klass_ids}) AND #{condition}
    SQL
    execute(<<~SQL.squish)
      UPDATE segment_klasses SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{element}', #{element})
      WHERE id IN (#{device_description_klass_ids}) AND #{condition}
    SQL
  end

  def device_description_klass_ids
    <<~SQL.squish
      SELECT segment_klasses.id FROM segment_klasses
      INNER JOIN element_klasses ON element_klasses.id = segment_klasses.element_klass_id
      WHERE element_klasses.name = 'device_description'
    SQL
  end
end
