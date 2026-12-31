# frozen_string_literal: true

module Usecases
  module GroupMessages
    class Create
      MAX_CONTENT_LENGTH = 2_000

      attr_reader :group, :params, :user

      def initialize(group:, params:, user:)
        @group = group
        @params = params
        @user = user
      end

      def perform!
        raise Errors::InvalidContent, 'the message is empty' if content.empty?

        if content.length > MAX_CONTENT_LENGTH
          raise Errors::InvalidContent, "the message is longer than #{MAX_CONTENT_LENGTH} characters"
        end

        send_message
      end

      private

      def content
        @content ||= params[:content].to_s.strip
      end

      def send_message
        Message.create_msg_notification(
          channel_id: channel.id,
          message_content: { data: content },
          message_from: user.id,
          message_to: recipient_ids,
        )
      end

      # group_user_ids resolves a group id over membership alone, so the admins and the sender need
      # their own ids; generate_notifications dedupes the overlap.
      def recipient_ids
        group.admins.ids.union([group.id, user.id])
      end

      def channel
        Channel.find_by(subject: Channel::GROUP_MESSAGE) ||
          raise(Errors::MissingChannel, "the channel #{Channel::GROUP_MESSAGE} is missing")
      end
    end
  end
end
