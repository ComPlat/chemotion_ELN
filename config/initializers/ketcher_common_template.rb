# frozen_string_literal: true

# Publishes the instance's Ketcher common templates (or the shipped default) under public/, where Ketcher loads them.

begin
  require Rails.root.join('lib/tasks/support/ketcher_common_templates_exporter.rb')
  source = KetcherCommonTemplatesExporter::TEMPLATES_INSTANCE
  source = KetcherCommonTemplatesExporter::TEMPLATES_DEFAULT unless File.exist?(source)
  destination = KetcherCommonTemplatesExporter::TEMPLATES_PUBLIC

  FileUtils.rm_rf(Dir.glob(destination))
  FileUtils.cp(source, destination)

  Rails.logger.info "Ketcher common templates copied from #{source} to #{destination}"
rescue StandardError => error
  Rails.logger.warn error
  Rails.logger.warn "Ketcher common templates source file not found: #{source}"
end
