# frozen_string_literal: true

module Chemotion
  # Finds items by the position of their points, without looking at all of them.
  class SurfaceGrid
    AROUND = [-1, 0, 1].product([-1, 0, 1]).freeze

    # @param reach [Float] the largest distance for which .near finds every item
    def initialize(reach)
      @reach = reach
      @cells = Hash.new { |cells, cell| cells[cell] = [] }
      @order = {}.compare_by_identity
    end

    # An item that has moved can be added again. It is then found at its old and new points.
    def add(item, points)
      @order[item] ||= @order.size
      points.each { |point| @cells[cell(point)] << item }
    end

    # @return [Array] all items with a point within reach of +position+, and maybe others nearby: each once, in
    #   the order in which they were first added
    def near(position)
      column, row = cell(position)
      items = AROUND.flat_map { |x, y| @cells.fetch([column + x, row + y], []) }
      items.uniq(&:object_id).sort_by { |item| @order[item] }
    end

    private

    def cell(point)
      point.map { |coordinate| (coordinate / @reach).floor }
    end
  end
end
