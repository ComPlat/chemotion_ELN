# frozen_string_literal: true

require 'shrine'
require 'shrine/storage/file_system'

# The storage folders (shrine.cache, shrine.store in app_config.yml) are set in to_prepare:
# AppConfig is not available in an initializer, and Shrine copies the storages into a subclass
# (AttachmentUploader) when that class loads — to_prepare runs ahead of eager loading.
Rails.application.config.to_prepare do
  config = AppConfig.new
  Shrine.storages = {
    cache: Shrine::Storage::FileSystem.new(config.get_value('shrine.cache')), # temporary
    store: Shrine::Storage::FileSystem.new(config.get_value('shrine.store')), # permanent
  }
end

Shrine.plugin :activerecord           # loads Active Record integration
Shrine.plugin :derivatives
Shrine.plugin :cached_attachment_data # enables retaining cached file across form redisplays
Shrine.plugin :restore_cached_data    # extracts metadata for assigned cached files
Shrine.plugin :signature              # adds MD5 signature metadata to uploaded files
Shrine.plugin :determine_mime_type, analyzer: :marcel
