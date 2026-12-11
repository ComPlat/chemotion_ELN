# frozen_string_literal: true

module Entities
  # One setting of config/app_config.yml as the admin surface sees it (represents an AppConfigItem).
  # A secret's value never leaves this entity: a set secret shows AppConfigItem::SECRET_PLACEHOLDER, an unset one nil.
  class TenantConfigItemEntity < Grape::Entity
    expose :key, documentation: { type: 'String', desc: 'dotted key of config/app_config.yml' }
    expose :read_only?, as: :read_only, documentation: {
      type: 'Boolean', desc: 'not settable by the tenant, or set by the operator (ENV)'
    }
    expose :description, documentation: { type: 'String' }
    expose :value, documentation: { desc: 'effective value, nil when not set; the placeholder for a set secret' }
    expose :secret?, as: :secret, documentation: { type: 'Boolean' }
    expose :secret_clearable?, as: :secret_clearable, documentation: {
      type: 'Boolean', desc: 'a tenant value the admin can remove; nil unless secret'
    }
    expose :type, documentation: { type: 'String', desc: 'declared type (String, Integer, Boolean, Array, JSON, …)' }

    # same rule as Usecases::TenantConfigItems::Update#writable_item
    def read_only?
      !object.available_for_tenant? || !object.operator_value.nil?
    end

    def description
      object.item_definition[:description]
    end

    def value
      effective = object.value
      return (AppConfigItem::SECRET_PLACEHOLDER if effective.present?) if secret?

      effective.is_a?(Regexp) ? effective.source : effective
    end

    def secret?
      object.secret? == true
    end

    # Only a tenant value (stored row) can be removed. An operator value (ENV) or a default (KEY__DEFAULT, yml)
    # would stay, and the secret would still be set after "clearing" it.
    def secret_clearable?
      !object.tenant_value.nil? if secret?
    end

    def type
      object.item_definition[:type]
    end
  end
end
