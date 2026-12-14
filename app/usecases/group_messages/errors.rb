# frozen_string_literal: true

module Usecases
  module GroupMessages
    module Errors
      class InvalidContent < StandardError; end
      class MissingChannel < StandardError; end
    end
  end
end
