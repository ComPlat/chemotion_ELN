# frozen_string_literal: true

module Usecases
  module TenantConfigItems
    # The settings of config/app_config.yml for the admin surface, one AppConfigItem per key, sorted by key.
    # params[:keys] limits the list to those keys in their order; Update answers with it.
    class List
      attr_accessor :params, :user

      def initialize(params:, user:)
        @params = params
        @user = user
      end

      def perform!
        return config.configuration_items.sort_by(&:key) if params[:keys].nil?

        params[:keys].filter_map { |key| config.get_item(key.to_s) }
      end

      private

      def config
        @config ||= AppConfig.new
      end
    end
  end
end
