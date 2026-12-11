# frozen_string_literal: true

# == Schema Information
#
# Table name: text_templates
#
#  id         :integer          not null, primary key
#  data       :jsonb
#  deleted_at :datetime
#  name       :string
#  type       :string
#  created_at :datetime         not null
#  updated_at :datetime         not null
#  user_id    :integer          not null
#
# Indexes
#
#  index_group_text_template           (user_id,name) UNIQUE WHERE ((type)::text = 'GroupTextTemplate'::text)
#  index_personal_text_template        (user_id,name) UNIQUE WHERE ((type)::text = 'PersonalTextTemplate'::text)
#  index_predefined_template           (name) UNIQUE WHERE ((type)::text = 'PredefinedTextTemplate'::text)
#  index_text_templates_on_deleted_at  (deleted_at)
#  index_text_templates_on_user_id     (user_id)
#

class TextTemplate < ApplicationRecord
  belongs_to :user

  TYPES = %w[SampleTextTemplate ReactionTextTemplate WellplateTextTemplate ScreenTextTemplate
             ResearchPlanTextTemplate ReactionDescriptionTextTemplate DeviceDescriptionTextTemplate
             ElementTextTemplate].freeze

  DEFAULT_TEMPLATES = {
    MS: %w[ei fab esi apci asap maldi m+ hr hr-ei hr-fab aa bb],
    _toolbar: %w[ndash h-nmr c-nmr ir uv ea],
  }.freeze

  def self.default_templates
    def_names = {}
    name.to_s.constantize::DEFAULT_TEMPLATES
      .each { |k, v| def_names[k] = PredefinedTextTemplate.where(name: v).pluck(:name) }
    def_names
  end

  def self.create_default_text_templates_for_user(id)
    ids = TextTemplate::TYPES.map do |type|
      klass = type.to_s.constantize
      klass.create(user_id: id, data: klass.default_templates)&.id
    end
    where(id: ids.compact)
  end
end
