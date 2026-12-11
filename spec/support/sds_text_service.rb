# frozen_string_literal: true

# The safety sheet specs run Ghostscript locally unless an example configures the PDF text
# service itself, so a developer's own SDS_TEXT_SERVICE__* cannot redirect them.
RSpec.configure do |config|
  config.around(:each, file_path: %r{spec/(lib/chemotion/sds_|api/chemotion/chemical_api_spec)}) do |example|
    names = %w[SDS_TEXT_SERVICE__URL SDS_TEXT_SERVICE__URL__DEFAULT SDS_TEXT_SERVICE__TIMEOUT
               SDS_TEXT_SERVICE__TIMEOUT__DEFAULT]
    saved = names.index_with { |name| ENV.fetch(name, nil) }
    names.each { |name| ENV.delete(name) }
    example.run
  ensure
    saved.each { |name, value| value.nil? ? ENV.delete(name) : ENV[name] = value }
  end
end
