# frozen_string_literal: true

# Same as ActiveStorage::Filename#sanitized (Rails 7.2); ActiveStorage is not loaded (config/application.rb).
module FilenameSanitizer
  REPLACED_CHARACTERS = "\u{202E}%$|:;/\t\r\n\\"

  def self.call(filename)
    filename.encode(Encoding::UTF_8, invalid: :replace, undef: :replace, replace: "\u{FFFD}")
            .strip
            .tr(REPLACED_CHARACTERS, '-')
  end
end
