# frozen_string_literal: true

class AddUniqueIndexToGroupTextTemplates < ActiveRecord::Migration[7.2]
  def change
    add_index :text_templates, %i[user_id name], unique: true,
                                                 where: "type = 'GroupTextTemplate'",
                                                 name: 'index_group_text_template'
  end
end
