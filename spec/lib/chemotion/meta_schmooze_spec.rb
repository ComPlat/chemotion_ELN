# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'MetaSchmooze' do
  # Only schmooze starts node in this application, and pgrep -P asks for the children of this very
  # process — so a node process from anywhere else cannot decide the outcome.
  def own_node_processes
    `pgrep -P #{Process.pid} node`.split
  end

  [Chemotion::QuillToPlainText, Chemotion::QuillToHtml].each do |converter|
    it "leaves no node process behind after #{converter} converted" do
      5.times { |i| converter.convert([{ insert: "line #{i}\n" }]) }

      expect(own_node_processes).to be_empty
    end
  end
end
