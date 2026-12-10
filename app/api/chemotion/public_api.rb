# frozen_string_literal: true

module Chemotion
  class PublicAPI < Grape::API
    # Candidate filenames for an instance-provided logo under public/logos, in preference
    # order. Fixed list rather than a glob: the path is echoed back to the browser, so it
    # must never be influenced by request input.
    ALTERNATE_LOGO_FILES = %w[chemotion-alternate.svg chemotion-alternate.png].freeze

    helpers do
      def send_notification(attachment, user, status, has_error: false)
        data_args = { filename: attachment.filename, comment: 'the file has been updated' }
        level = 'success'
        if has_error
          data_args['comment'] = ' an error has occurred, the file is not changed.'
          level = 'error'
        elsif status == 4
          data_args['comment'] = ' file has not changed.'
          level = 'info'
        elsif @status == 7
          data_args['comment'] = ' an error has occurred while force saving the document, please review your changes.'
          level = 'error'
        end
        Message.create_msg_notification(
          channel_subject: Channel::EDITOR_CALLBACK, message_from: user.id,
          data_args: data_args, attach_id: attachment.id, research_plan_id: attachment.attachable_id, level: level
        )
      end
    end

    namespace :public do
      get 'ping' do
        status 204
      end

      namespace :token do
        desc 'Generate Token'
        params do
          requires :username, type: String, desc: 'Username'
          requires :password, type: String, desc: 'Password'
        end
        post do
          token = Usecases::Public::BuildToken.execute!(params)
          error!('401 Unauthorized', 401) if token.blank?

          { token: token }
        end
      end

      namespace :workshop_guide do
        desc 'Whether workshop wiki content has been synced (see `rake workshop_guide:sync`), ' \
             'and the display title configured via WORKSHOP_GUIDE_TITLE'
        get 'available' do
          {
            available: Rails.public_path.join('workshop', 'home.md').file?,
            title: ENV.fetch('WORKSHOP_GUIDE_TITLE', 'Workshop Guide'),
          }
        end
      end

      namespace :logo do
        desc 'Path of the instance-provided logo under public/logos, or null when there is none. ' \
             'Resolved server-side so stock instances do not log a 404 for the absent file.'
        get 'alternate' do
          name = ALTERNATE_LOGO_FILES.find { |file| Rails.public_path.join('logos', file).file? }
          { src: name && "/logos/#{name}" }
        end
      end

      namespace :omniauth_providers do
        desc 'get omniauth providers'
        get do
          # With devise.db_login_enabled off the home page hides its password form; admins still use /users/sign_in.
          { omniauth_providers: Chemotion::OmniauthProviders.new.buttons,
            extra_rules: { signup_enabled: AppConfig.get('devise.sign_up_enabled'),
                           db_login_enabled: AppConfig.get('devise.db_login_enabled') } }
        end
      end

      namespace :devise_mappings do
        desc 'get devise module mappings'
        get do
          mappings = Devise.mappings[:user]&.modules&.map { |m| { m.to_s => true } }&.reduce(:merge!)
          mappings['unlock_strategy_enabled'] = User.unlock_strategy_enabled?(:email)
          mappings['minimum_password_length'] = User.password_length.min
          { devise_mappings: mappings }
        end
      end

      namespace :about do
        desc 'get Chemotion ELN - About Infos'
        get do
          current_version = []
          Chemotion::Application.config.version.each do |k, v|
            next if v.to_s == '0'

            current_version << "#{k.humanize}: #{v}"
          end
          changelog_version = Chemotion::Application.config.version['version']&.delete('.')
          changelog_link =  "https://github.com/ComPlat/chemotion_ELN/blob/main/CHANGELOG.md##{changelog_version}"

          { version: current_version, changelog_link: changelog_link }
        end
      end

      namespace :download do
        desc 'download file for editoring'
        before do
          error!('401 Unauthorized', 401) if params[:token].nil?
        end
        get do
          content_type 'application/octet-stream'
          payload = JsonWebToken.decode(params[:token], purpose: :editor)
          error!('401 Unauthorized', 401) if payload.empty?

          att_id = payload['att_id']&.to_i
          user_id = payload['user_id']&.to_i
          @attachment = Attachment.find_by(id: att_id)
          @user = User.find_by(id: user_id)
          error!('401 Unauthorized', 401) if @attachment.nil? || @user.nil?
          header['Content-Disposition'] = "attachment; filename=\"#{@attachment.filename}\""
          env['api.format'] = :binary
          @attachment.read_file
        end
      end

      namespace :callback do
        desc 'start to save a document'
        # callback status description
        # 0 - no document with the key identifier could be found,
        # 1 - document is being edited,
        # 2 - document is ready for saving,
        # 3 - document saving error has occurred,
        # 4 - document is closed with no changes,
        # 6 - document is being edited, but the current document state is saved,
        # 7 - error has occurred while force saving the document.
        after_validation do
          error!('401 Unauthorized', 401) if params[:key].nil?
          payload = JsonWebToken.decode(params[:key], purpose: :editor)
          error!('401 Unauthorized', 401) if payload.empty?
          @status = params[:status].is_a?(Integer) ? params[:status] : 0

          if @status > 1
            attach_id = payload['att_id']&.to_i
            @url = params[:url]
            @attachment = Attachment.editing.find_by(id: attach_id)
            error!("404 Not Found, edited attachment id: #{attach_id}", 404) unless @attachment
            user_id = payload['user_id']&.to_i
            @user = User.find_by(id: user_id)
            error!('401 Unauthorized', 401) if @user.nil?
          end
        end

        params do
          optional :key, type: String, desc: 'token'
          optional :status, type: Integer, desc: 'status (see description)'
          optional :url, type: String, desc: 'file url', values: lambda { |v|
            docserver_uri = AppConfig.get('editors.docserver.uri')
            docserver_uri.present? && v.start_with?(docserver_uri)
          }
        end
        get do
          status 200
          { error: 0 }
        end

        post do
          # begin
          case @status
          when 1
            nil # document is still being edited, nothing to persist yet
          when 2
            # prevent saving if the file is not locked for editing
            error!('401 Unauthorized', 401) if @attachment.not_editing?

            response = Faraday.get(@url)
            raise 'Bad response' unless response.success?

            @attachment.attachment = StringIO.new(response.body)
            @attachment.editing_end!
            @attachment.save!
          else
            @attachment.editing_end!
            @attachment.save!
          end
          send_notification(@attachment, @user, @status) unless @status <= 1
          # rescue StandardError => err
          # Rails.logger.error(
          #   <<~LOG
          #   **** OO editor error while saving *****************
          #   #{params}
          #   #{err}
          #   LOG
          # )
          #   send_notification(@attachment, @user, @status, true)
          # end
          status 200
          { error: 0 }
        end
      end

      resource :computed_props do
        params do
          requires :token, type: String
          requires :compute_id, type: Integer

          requires :data, type: String
        end

        post do
          secret = AppConfig.get('compute_config.receiving_secret')
          error!('Compute service is not configured', 503) if secret.blank?
          # compared in constant time
          unless ActiveSupport::SecurityUtils.secure_compare(secret, params[:token].to_s)
            error!('401 Unauthorized', 401)
          end

          cp = ComputedProp.find(params[:compute_id])
          return if cp.nil?

          cp.status = params[:code]&.downcase

          begin
            ComputedProp.from_raw(cp.id, params[:data])
          rescue StandardError => e
            Rails.logger.error("ComputedProp calculation fail: #{e.message}")
            cp.status = 'failure'
            cp.save!
          end
          cp = ComputedProp.find(params[:compute_id])
          Message.create_msg_notification(
            channel_subject: Channel::COMPUTED_PROPS_NOTIFICATION, message_from: cp.creator,
            data_args: { sample_id: cp.sample_id, status: cp.status }, cprop: ComputedProp.find(cp.id),
            level: %w[success completed].include?(cp.status) ? 'success' : 'error'
          )
        end
      end
    end
  end
end
