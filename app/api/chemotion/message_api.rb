# frozen_string_literal: true

module Chemotion
  # Publish-Subscription MessageAPI
  class MessageAPI < Grape::API
    helpers GroupAdminHelpers

    resource :messages do
      desc 'Get message configuration'
      get 'config' do
        # The floors keep a too-low setting from driving every client into a runaway polling loop.
        app_config = AppConfig.new
        {
          messageEnable: app_config.get_value('messaging.enable'),
          messageAutoInterval: [app_config.get_value('messaging.auto_interval').to_i, 500].max,
          idleTimeout: [app_config.get_value('messaging.idle_time').to_i, 5].max,
        }
      end

      desc 'Return messages of the current user'
      params do
        requires :is_ack, type: Integer, desc: 'whether messages are acknowledged or not'
      end
      get 'list' do
        messages = NotifyMessage.where(receiver_id: current_user.id)
        messages = messages.where(is_ack: params[:is_ack]) if params[:is_ack] < 9
        message_list = present(messages, with: Entities::MessageEntity, root: 'messages')

        # the pack file name changes with every deployment; the client compares it and asks the user to reload
        pack_path = Shakapacker.manifest.send(:data)&.fetch('application.js', nil)
        message_list[:version] = File.basename(pack_path) if pack_path

        # .ids does not work here as it uses the primary key which the database view notify_messages does not have.
        # A notification whose content is flagged silent (see CollectionShareNotifier) is delivered so
        # the frontend can act on it, but must not sit "unread" waiting for a toast dismiss that will
        # never come — auto-ack it the same way channel 5 already is. update_all (unlike update!)
        # doesn't auto-touch updated_at, so it's set explicitly to keep that parity.
        auto_ack_ids = messages.where(channel_type: 5)
                               .or(messages.where("content ->> 'silent' = 'true'"))
                               .pluck(:id)
        # Notification has no validations/callbacks (belongs_to :message/:user only), so update_all
        # is behaviorally identical to a per-row update! here — see the identical justification on
        # Usecases::Collections::UpdateTree's own Rails/SkipsModelValidations disable.
        # rubocop:disable Rails/SkipsModelValidations
        Notification.where(id: auto_ack_ids).update_all(is_ack: 1, updated_at: Time.current) if auto_ack_ids.any?
        # rubocop:enable Rails/SkipsModelValidations
      end

      desc 'Return spectra messages of the current user'
      params do
        requires :is_ack, type: Integer, desc: 'messages is acknowledged or not'
      end
      get 'spectra' do
        messages = NotifyMessage.where(receiver_id: current_user.id, subject: 'Chem Spectra Notification')
        messages = messages.where(is_ack: params[:is_ack]) if params[:is_ack] < 9
        messages.where(channel_type: 8).find_each do |msg|
          Notification.find(msg.id)&.update!(is_ack: 1)
        end

        present messages, with: Entities::MessageEntity, root: :messages
      end

      desc 'Return channels'
      params do
        requires :channel_type, type: Integer, desc: '9: system; 8: system user'
      end
      get 'channels' do
        channels = Channel.where(channel_type: params[:channel_type])
        present channels, with: Entities::ChannelEntity, root: 'channels'
      end

      desc 'Return channels by current_user'
      get 'channels_user' do
        channels = Channel.where(channels: 8)
                          .select(
                            <<~SQL.squish,
                              id, subject, created_at, updated_at, msg_template,
                              (select user_id from subscriptions
                              where channel_id = channels.id
                              and user_id = #{current_user.id} limit 1) as user_id
                            SQL
                          )
        present channels, with: Entities::ChannelEntity, root: 'channels'
      end

      desc 'get Individual users notification channel'
      get 'channel_individual' do
        Channel.find_by(subject: Channel::SEND_INDIVIDUAL_USERS)
      end

      namespace :ack do
        desc 'acknowledged message by current user'
        params do
          requires :ids, type: Array, desc: 'notification ids'
          optional :archive, type: Boolean, desc: 'archive notification'
        end
        put do
          return if params[:ids].nil?

          notifications = Notification.where(id: params[:ids], user_id: current_user.id)
          params_arr = { is_ack: params[:archive] ? 2 : 1 }
          notifications.each do |notif|
            notif.update!(params_arr)
          end

          present notifications, with: Entities::NotificationEntity, root: :ack
        end
      end

      namespace :subscribe do
        desc 'subscribe and unsubscribe a channel by current user'
        params do
          requires :channel_id, type: Integer, desc: 'channel id'
          requires :subscribe, type: Boolean, desc: 'true: subscribe; false: unscribe'
        end
        post do
          channel = Channel.find(params[:channel_id])
          return if channel.nil?

          subscription = if params[:subscribe]
                           Subscription.create(channel_id: channel.id, user_id: current_user.id)
                         else
                           Subscription.find_by(channel_id: channel.id, user_id: current_user.id).destroy
                         end

          present subscription, with: Entities::SubscriptionEntity
        end
      end

      namespace :new do
        desc 'new system message'
        params do
          requires :channel_id, type: Integer, desc: 'channel id'
          requires :content, type: String, desc: 'message content'
          optional :user_ids, type: Array, desc: 'notification user ids',
                              coerce_with: ->(val) { val.filter { |id| id.is_a?(Integer) } }
        end
        post do
          # Instance Admins send to any user; a group admin only to members of the groups they administrate.
          unless current_user.is_a?(Admin)
            target_ids = params[:user_ids].to_a.uniq
            error!('401 Unauthorized', 401) if target_ids.empty? || (target_ids - administrated_member_ids).any?
          end

          message = Message.create_msg_notification(
            channel_id: params[:channel_id],
            message_content: { data: params[:content] },
            message_from: current_user.id,
            message_to: params[:user_ids],
          )

          { status: 201 } if message
        end
      end
    end
  end
end
