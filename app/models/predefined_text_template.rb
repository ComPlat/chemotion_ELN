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

class PredefinedTextTemplate < TextTemplate
  def self.init_seeds
    filepath = Rails.root.join('db/seeds/json/text_template_seeds.json')
    predefined_template_seeds_path = File.join(filepath)
    predefined_templates = JSON.parse(File.read(predefined_template_seeds_path))

    predefined_templates.each do |template|
      next if TextTemplate.where(name: template['name'], type: 'PredefinedTextTemplate').any?

      template_name = template.delete('name')
      TextTemplate.create!(
        type: 'PredefinedTextTemplate',
        name: template_name,
        data: template,
        user_id: Admin.default_admin&.id,
      )
    end
  end
end
