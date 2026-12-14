# frozen_string_literal: true

module Chemotion
  # Relation graph around one element (issue #3789).
  class ElementGraphAPI < Grape::API
    # Disabled unless the :element_graph UI component is turned on in config/ui_components.yml
    # (kept in sync with the frontend). A disabled feature answers like a route that does not exist.
    before do
      error!('404 Not Found', 404) unless UiComponents.enabled?(:element_graph)
    end

    resource :element_graph do
      desc 'Fetch the graph of elements related to an element'

      params do
        requires :element_type, type: String, values: %w[sample reaction wellplate research_plan screen element]
        requires :element_id, type: Integer
        optional :radius, type: Integer, values: 1..10, default: 5
      end

      get do
        element = Usecases::ElementGraph::Access::ELEMENT_CLASS.fetch(params[:element_type])
                                                               .find_by(id: params[:element_id])
        # Same answer for "missing" and "not readable" so the response does not reveal which elements exist.
        error!('404 Not Found', 404) unless element && ElementPolicy.new(current_user, element).read?

        Usecases::ElementGraph::Build.new(user: current_user, element: element, radius: params[:radius]).perform!
      end
    end
  end
end
