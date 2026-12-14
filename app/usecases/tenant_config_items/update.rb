# frozen_string_literal: true

module Usecases
  module TenantConfigItems
    # Writes the tenant values of several keys in one transaction, all or nothing; nil removes a tenant value,
    # the secret placeholder keeps the secret. Raises Error listing every invalid key at once; audits
    # config.changed per changed key after the commit, never with a value.
    class Update
      BOOLEAN_STRINGS = %w[true false].freeze
      TYPE_ERRORS = {
        'Integer' => 'must be a whole number',
        'Array' => 'must be an array',
        'JSON' => 'must be valid JSON',
        'Regexp' => 'must be a valid regular expression',
      }.freeze

      # A write that cannot be applied; errors is { key => message }, the messages never contain a value
      class Error < StandardError
        attr_reader :errors

        def initialize(errors)
          @errors = errors
          super("invalid values: #{errors.keys.join(', ')}")
        end
      end

      attr_accessor :params, :user

      def initialize(params:, user:)
        @params = params
        @user = user
      end

      def perform!
        values = params[:values].to_h.transform_keys(&:to_s)
        normalized = normalize_all(values)
        # requires_new: all or nothing even inside an outer transaction (own savepoint)
        changed = TenantConfigItem.transaction(requires_new: true) do
          normalized.select { |item, value| store(item, value) }.keys.map(&:key)
        end
        # audited after the commit: a rolled-back save leaves no config.changed behind
        changed.each do |key|
          AuditEvent.record(action: 'config.changed', actor: user, meta: { key: key })
        end

        List.new(params: { keys: values.keys }, user: user).perform!
      end

      private

      def config
        @config ||= AppConfig.new
      end

      # { item => value to store, nil removes }; collects every invalid key before raising
      def normalize_all(values)
        errors = {}
        normalized = values.each_with_object({}) do |(key, value), acc|
          item = writable_item(key)
          acc[item] = normalize(item, value) unless item.secret? && value == AppConfigItem::SECRET_PLACEHOLDER
        rescue Error => e
          errors.merge!(e.errors)
        end
        raise Error, errors if errors.any?

        normalized
      end

      def writable_item(key)
        item = config.get_item(key)
        raise Error, { key => 'is not a tenant setting' } unless item&.available_for_tenant?
        raise Error, { key => 'is set by the operator' } unless item.operator_value.nil?

        item
      end

      # nil = remove the tenant value; otherwise the value cast to the key's type, as stored
      def normalize(item, value)
        return if value.nil? || (item.secret? && value == '')

        type = item.item_definition[:type]
        raise Error, { item.key => 'must be true or false' } if type == 'Boolean' && !boolean?(value)

        cast = AppConfigTypecaster.new(type).cast(value)
        check_negative_integer(item, type, cast)
        storable(cast)
      rescue ArgumentError, TypeError, JSON::ParserError, RegexpError
        raise Error, { item.key => TYPE_ERRORS.fetch(type, "must be a valid #{type}") }
      end

      def check_negative_integer(item, type, value)
        return if type != 'Integer' || !value.negative?

        raise Error, { item.key => 'must be 0 or a positive integer' }
      end

      def storable(value)
        value.is_a?(Regexp) ? value.source : value
      end

      # The typecaster reads everything but 'true' as false; a tenant typing 'yes' should hear about it
      def boolean?(value)
        value.in?([true, false]) || value.to_s.strip.in?(BOOLEAN_STRINGS)
      end

      # Compared through JSON: the stored value comes back with string keys (and jsonb reorders them), the cast
      # one has symbols
      def same_value?(stored, value)
        JSON.parse(stored.to_json) == JSON.parse(value.to_json)
      end

      def store(item, value) # rubocop:disable Naming/PredicateMethod -- writes; the result says whether it changed
        record = TenantConfigItem.find_by(key: item.key)
        return false if record.nil? && value.nil?

        if value.nil?
          record.destroy!
          return true
        end

        record ||= TenantConfigItem.new(key: item.key)
        return false if !record.new_record? && same_value?(record.value, value)

        record.update!(value: value, updated_by: user)
        true
      end
    end
  end
end
