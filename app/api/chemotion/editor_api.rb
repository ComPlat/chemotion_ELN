# frozen_string_literal: true

module Chemotion
  # Editor API
  class EditorAPI < Grape::API
    # The editor token outlives a whole editing session (see 'start').
    EDITOR_TOKEN_EXPIRATION = 1.day
    # Development and test fall back to a fixed secret; production must set ONLY_OFFICE_SECRET_KEY_BASE.
    DEVELOPMENT_ONLY_OFFICE_SECRET = 'only-office-development-secret'

    helpers AttachmentHelpers
    helpers do
      def only_office_secret
        AppConfig.get('only_office_secret_key_base') ||
          (DEVELOPMENT_ONLY_OFFICE_SECRET unless Rails.env.production?)
      end
    end

    namespace :editor do
      desc 'get editor config'
      get :config do
        editor = DocumentEditorConfig.new
        {
          docserver_api: editor.docserver_url,
          address: editor.info_address,
          title: editor.info_title,
          name: editor.info_name,
          logo: editor.info_logo,
          mail: editor.info_mail,
          website: editor.info_website,
          feedbackurl: editor.info_feedback_url,
          callback_server: editor.callbackserver_url,
          author_name: current_user.name,
          author_id: current_user.id,
        }
      end

      route_param :id do
        desc 'start/stop editing a document'
        params do
          requires :id, type: Integer, desc: 'attachment id'
        end

        after_validation do
          @attachment = Attachment.find_by(id: params[:id])
          error!('401 Unauthorized', 401) unless @attachment && read_access?(@attachment, current_user)
        end

        get 'start' do
          error!('401 Unauthorized', 401) unless @attachment.editable_document?
          error!('401 Document is already being edited', 401) if @attachment.editing?
          payload = {
            att_id: @attachment.id,
            user_id: current_user.id,
          }
          @attachment.editing_start!
          file_extension = @attachment.editable_document? && @attachment.file_extension
          # The token is OnlyOffice's document key and authorises the download and the
          # save callback. The save callback only arrives once the document is closed,
          # so the token must outlive a whole editing session.
          token = JsonWebToken.encode(payload, EDITOR_TOKEN_EXPIRATION.from_now, purpose: :editor)
          only_office_payload = {
            width: '100%',
            height: '950px',
            type: 'desktop',
            document: {
              att_id: @attachment.id,
              fileType: file_extension,
              key: token,
              title: @attachment.filename,
              url: "#{AppConfig.get('editors.docserver.callback_server')}/api/v1/public/download?token=#{token}",
              permissions: {
                download: true,
                edit: true,
                fillForms: false,
                review: false,
              },
            },
            editorConfig: {
              callbackUrl: "#{AppConfig.get('editors.docserver.callback_server')}/api/v1/public/callback",
              mode: 'edit',
              lang: 'en',
              customization: {
                chat: false,
                compactToolbar: false,
                customer: {
                  address: AppConfig.get('editors.info.address'),
                  info: AppConfig.get('editors.info.title'),
                  logo: AppConfig.get('editors.info.logo'),
                  mail: AppConfig.get('editors.info.mail'),
                  name: AppConfig.get('editors.info.name'),
                  www: AppConfig.get('editors.info.website'),
                },
                feedback: {
                  url: AppConfig.get('editors.info.feedbackurl'),
                  visible: false,
                },
                forcesave: false,
                help: false,
                logo: {
                  image: AppConfig.get('editors.info.logo'),
                  imageEmbedded: AppConfig.get('editors.info.logo'),
                  url: AppConfig.get('editors.info.website'),
                },
                showReviewChanges: false,
                zoom: 100,
              },
            },
          }
          only_office_token = JWT.encode only_office_payload, only_office_secret

          { token: token, only_office_token: only_office_token }
        end

        get :end do
          @attachment.editing_end!
          { message: 'ok' }
        end
      end
    end
  end
end
