# frozen_string_literal: true

module Usecases
  module TextTemplates
    # Text templates of a group: readable by its members and admins, editable by its admins.
    class Group
      class Forbidden < StandardError; end

      def initialize(current_user)
        @current_user = current_user
      end

      def list
        GroupTextTemplate.where(user_id: visible_group_ids).includes(:user).order(id: :desc)
      end

      def create(params)
        group = administrated_group(params[:group_id])
        GroupTextTemplate.create!(user_id: group.id, name: params[:name], data: params[:data] || {})
      end

      def update(params)
        template = find(params[:id])
        template.update!(name: params[:name], data: params[:data] || template.data)
        template
      end

      def destroy(params)
        template = find(params[:id])
        template.destroy
        template
      end

      def administrated_group_ids
        return [] unless @current_user.respond_to?(:administrated_accounts)

        @current_user.administrated_accounts.where(type: 'Group').ids
      end

      private

      # admins who left the group still manage it (see GroupAPI GET /groups)
      def visible_group_ids
        @current_user.group_ids | administrated_group_ids
      end

      def administrated_group(id)
        ::Group.find(id).tap do |group|
          raise Forbidden unless group.administrated_by?(@current_user)
        end
      end

      def find(id)
        template = GroupTextTemplate.find(id)
        administrated_group(template.user_id)
        template
      end
    end
  end
end
