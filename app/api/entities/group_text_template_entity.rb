# frozen_string_literal: true

module Entities
  class GroupTextTemplateEntity < TextTemplateEntity
    expose :group_id, :group_name
    expose :editable do |template, options|
      options[:administrated_group_ids]&.include?(template.user_id) || false
    end

    private

    def group_id
      object.user_id
    end

    def group_name
      object.user&.name
    end
  end
end
