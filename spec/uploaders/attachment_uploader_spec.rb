# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AttachmentUploader do
  # The derivative builders read the uploaded file from a Tempfile; a GC run in between must not
  # delete it under them.
  it 'keeps the temp file for the builders when GC runs in between', :aggregate_failures do
    allow_any_instance_of(Usecases::Attachments::Converter::FileConverter) # rubocop:disable RSpec/AnyInstance
      .to receive(:create_derivative).and_wrap_original do |original, *args|
        GC.start
        original.call(*args)
      end

    attachment = create(:attachment, :with_tif_file)

    expect(attachment.attachment_attacher.derivatives[:conversion]).to be_present
    expect(attachment.attachment_attacher.derivatives[:conversion].exists?).to be(true)
  end
end
