# frozen_string_literal: true

module Chemotion
  # Tenant settings for the admin surface; the work is in Usecases::TenantConfigItems,
  # Entities::TenantConfigItemEntity presents the items and never shows a secret.
  class TenantConfigItemAPI < Grape::API
    resource :admin do
      before { error!('401 Unauthorized', 401) unless current_user.is_a?(Admin) }

      namespace :tenant_config_items do
        desc 'All settings with effective value; read_only where the tenant cannot set them'
        get do
          items = Usecases::TenantConfigItems::List.new(params: {}, user: current_user).perform!
          present items, with: Entities::TenantConfigItemEntity, root: :items
        end

        desc 'Set or remove the tenant values of several keys at once'
        params do
          requires :values, type: Hash, desc: "{ '<key>' => JSON value }; null removes that key's tenant value"
        end
        put do
          values = JSON.parse(params[:values].to_json) # plain Hash/Array values, not Hashie
          items = Usecases::TenantConfigItems::Update.new(params: { values: values }, user: current_user).perform!
          present items, with: Entities::TenantConfigItemEntity, root: :items
        rescue Usecases::TenantConfigItems::Update::Error => e
          error!({ error: 'invalid values', errors: e.errors }, 422)
        end
      end
    end
  end
end
