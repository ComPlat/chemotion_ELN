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

class ReactionDescriptionTextTemplate < TextTemplate
  DEFAULT_TEMPLATES = {
    _toolbar: %w[
      ndash water-free resin-solvent resin-solvent-reagent hand-stop
      reaction-procedure gpx-a gpx-b washed-nahco3 acidified-hcl tlc-control
      dried isolated residue-purified residue-adsorbed residue-dissolved
    ],
  }.freeze
end
