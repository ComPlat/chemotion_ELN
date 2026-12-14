# frozen_string_literal: true

class AddGroupMessageChannel < ActiveRecord::Migration[7.2]
  # Repeated instead of read from Channel: a data migration has to keep working when the model
  # moves on (see the code style, Migrations).
  SUBJECT = 'Group Message'
  # channel_type 8 — generate_notifications delivers to the given ids, resolving a group id to its
  # members.
  CHANNEL_TYPE = 8

  class Channel < ActiveRecord::Base; end

  def up
    Channel.find_or_create_by!(subject: SUBJECT) { |channel| channel.channel_type = CHANNEL_TYPE }
  end

  def down
    Channel.find_by(subject: SUBJECT)&.destroy
  end
end
