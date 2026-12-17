# frozen_string_literal: true

TPA_EXPIRATION = 48.hours

module Chemotion
  # Publish-Subscription MessageAPI
  class ThirdPartyAppAPI < Grape::API
    helpers AttachmentHelpers
    helpers ThirdPartyAppHelpers
    helpers ThirdPartyAppUploadSlotHelpers
    helpers ThirdPartyAppVariationsHelpers

    # desc: public endpoint for third party apps to {down,up}load files
    namespace :public do
      resource :third_party_apps, requirements: { token: %r{[^\/]+} } do
        route_param :token, regexp: /^[\w-]+\.[\w-]+\.[\w-]+$/ do
          after_validation do
            parse_payload(JsonWebToken.decode(params[:token], purpose: :third_party_app))
          end
          desc 'download file to 3rd party app'
          get '/' do
            download_attachment_to_third_party_app
          end

          get '/*' do
            download_attachment_to_third_party_app
          end

          desc 'Upload file from 3rd party app'
          params do
            requires :file, type: File, desc: 'File to upload'
            optional :attachmentName, type: String, desc: 'Name of the file'
          end
          post '/' do
            upload_attachment_from_third_party_app
          end
        end
      end

      resource :third_party_app_variations, requirements: { token: %r{[^/]+} } do
        route_param :token, regexp: /^[\w-]+\.[\w-]+\.[\w-]+$/ do
          after_validation do
            parse_variations_payload(JsonWebToken.decode(params[:token], purpose: :third_party_app))
          end
          desc 'download reaction variations JSON to 3rd party app'
          get '/' do
            download_variations_to_third_party_app
          end

          desc 'upload reaction-variations statistics result (a zip) from 3rd party app'
          params do
            requires :file, type: File,
                            desc: 'result.zip bundling the statistics workbook (.xlsx) and the summary tables (.json)'
            optional :request_id, type: String, desc: 'echoed request_id; validated against the token when present'
            optional :id, type: String, desc: 'echoed reaction id; validated against the token when present'
          end
          post '/' do
            upload_variations_result_from_third_party_app
          end
        end
      end
    end

    resource :third_party_apps do
      rescue_from ActiveRecord::RecordNotFound do
        error!('Record not found', 404)
      end
      namespace :admin do
        before do
          error!('Unauthorized. User has to be admin.', 401) unless current_user.is_a?(Admin)
        end
        after_validation do
          params[:name]&.strip!
          params[:url]&.strip!
          params[:file_types]&.strip!
        end

        desc 'create new third party app entry'
        params do
          requires :url, type: String, allow_blank: false, desc: 'The url in order to redirect to the app.'
          requires :name, type: String, allow_blank: false,
                          desc: 'name of third party app. User will chose correct app based on names.'
          requires :file_types, type: String, desc: 'comma separated mime-types'
        end

        rescue_from ActiveRecord::RecordInvalid do |e|
          error!(e.record.errors.full_messages.join(', '), 400)
        end

        post do
          ThirdPartyApp.create!(declared(params))
          status 201
        end

        route_param :id, type: Integer, desc: '3rd party app id' do
          desc 'update a third party app entry'
          params do
            optional :url, type: String, allow_blank: false, desc: 'The url where the 3rd party app lives.'
            optional :name, type: String, allow_blank: false, desc: 'Name of third party app.'
            optional :file_types, type: String, desc: 'comma separated mime-types'
          end

          put do
            ThirdPartyApp.find(params[:id]).update!(declared(params, include_missing: false))
            status 201
          end

          desc 'delete third party app entry'
          delete do
            ThirdPartyApp.delete(params[:id])
            status 201
          end
        end
      end

      desc 'get all thirdPartyApps'
      get do
        present ThirdPartyApp.all, with: Entities::ThirdPartyAppEntity
      end

      desc 'create token for use in download public_api'
      params do
        requires :attID, type: Integer, desc: 'Attachment ID'
        requires :appID, type: Integer, desc: 'id of the third party app'
      end

      get 'token' do
        prepare_payload
        parse_payload
        encode_and_cache_token
        return error!('No read access to attachment', 403) unless read_access?(@attachment, @current_user)

        # redirect url with callback url to {down,up}load file: NB path should match the public endpoint
        "#{@app.url}?url=#{CGI.escape(token_uri.to_s)}"
      end

      desc 'create token for sending reaction variations to a 3rd party app'
      params do
        requires :reactionID, type: Integer, desc: 'Reaction ID'
        requires :appID, type: Integer, desc: 'id of the third party app'
        requires :variationUuids, type: Array[String], desc: 'UUIDs of variation rows to send'
        optional :columnOrder, type: Array[String],
                               desc: 'array of strings describing the order of the columns'
      end

      # POST: the row selection can be hundreds of uuids, too long for a query string.
      post 'variations_token' do
        prepare_variations_payload
        parse_variations_payload
        encode_and_cache_variations_token
        "#{@app.url}?url=#{CGI.escape(variations_token_uri.to_s)}&method=VariationStatistics"
      end

      desc 'get chemotion handler url'
      params do
        requires :attID, type: Integer, desc: 'Attachment ID'
        optional :type, type: Integer, default: 0, desc: 'Format of the link'
      end

      get 'url' do
        params[:appID] = 0
        prepare_payload
        parse_payload
        encode_and_cache_token
        uri = token_uri
        url = uri.to_s
        escaped_url = CGI.escape(url)
        case params[:type]
        when 1
          uri.scheme = 'chemotion'
          uri.to_s
        when 2
          "chemotion://#{@attachment.id}?url=#{escaped_url}"
        when 3
          url
        else
          element = @attachment.root_element
          path = "#{element.class.name.downcase}/#{element&.id}"
          dataset = @attachment.attachable
          if dataset.is_a?(Container)
            analysis = dataset.parent
            path += "/analysis/#{analysis.id}" if analysis.present?
            path += "/dataset/#{dataset.id}"
          end
          "chemotion://?url=#{escaped_url}&path=#{CGI.escape(path)}"
        end
      end

      route_param :id, type: Integer, desc: '3rd party app id' do
        desc 'get a thirdPartyApps by id'
        get do
          ThirdPartyApp.find(params[:id])
        end
      end
    end
  end
end
