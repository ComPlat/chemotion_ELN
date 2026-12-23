# frozen_string_literal: true

module Usecases
  module Public
    # Token for POST /api/v1/public/token; see {Usecases::Authentication::BuildToken}.
    class BuildToken
      def self.execute!(params)
        Usecases::Authentication::BuildToken.execute!(params)
      end
    end
  end
end
