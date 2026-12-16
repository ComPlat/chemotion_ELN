# frozen_string_literal: true

class AddLabimotionNotificationChannels < ActiveRecord::Migration[6.1]
  SUBJECTS = [Channel::TEMPLATE_SHARE_NOTIFICATION, Channel::AI_TEMPLATE_NOTIFICATION].freeze

  def up
    SUBJECTS.each do |subject|
      Channel.create_with(
        channel_type: 8,
        msg_template: { data: '%<text>s' },
      ).find_or_create_by(subject: subject)
    end
  end

  def down
    SUBJECTS.each do |subject|
      channel = Channel.find_by(subject: subject)
      next if channel.nil?

      message_ids = Message.where(channel_id: channel.id).ids
      Notification.where(message_id: message_ids).delete_all
      Message.where(id: message_ids).delete_all
      channel.destroy
    end
  end
end
