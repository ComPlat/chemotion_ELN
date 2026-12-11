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

# user_id is the group the template belongs to; it is removed together with the group
# through User has_many :text_templates, dependent: :destroy.
class GroupTextTemplate < TextTemplate
  validates :user_id, presence: true
  validates :name, presence: true, uniqueness: { scope: :user_id }
end
