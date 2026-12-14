# frozen_string_literal: true

# Counts SQL statements issued in the block, ignoring schema, transaction and cached queries.
module ElementGraphQueryCounter
  IGNORED_NAMES = %w[SCHEMA TRANSACTION].freeze

  def count_queries(&block)
    count = 0
    counter = lambda do |_name, _start, _finish, _id, payload|
      next if payload[:cached] || IGNORED_NAMES.include?(payload[:name])
      next if payload[:sql].to_s.match?(/\A\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i)

      count += 1
    end
    ActiveSupport::Notifications.subscribed(counter, 'sql.active_record', &block)
    count
  end
end

RSpec.configure { |config| config.include ElementGraphQueryCounter }
