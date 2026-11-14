# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Inbox container deletion', type: :request do
  let(:root) { create(:inbox_container_root) }
  let(:user) { create(:person, container: root) }
  let(:device_box) { create(:container, parent: root, container_type: 'sender_box_68') }
  let(:dataset) { create(:container, parent: device_box, container_type: 'dataset') }
  let!(:attachment) { create(:attachment, attachable: dataset, created_for: user.id, created_by: user.id) }

  before do
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(user) # rubocop:disable RSpec/AnyInstance
  end

  it 'deletes the dataset, its attachment record and the stored file on success' do
    uploaded_file = attachment.attachment
    expect(uploaded_file.exists?).to be(true)

    delete "/api/v1/containers/#{dataset.id}"

    expect(response).to have_http_status(:no_content)
    expect([Container.exists?(dataset.id), Attachment.exists?(attachment.id), uploaded_file.exists?])
      .to eq([false, false, false])
  end

  it 'refreshes the server count after deleting the dataset and all its files' do
    get '/api/v1/inbox', params: { cnt_only: true }
    expect(parsed_json_response.fetch('inbox').fetch('inbox_count')).to eq(1)

    delete "/api/v1/containers/#{dataset.id}"
    expect(response).to have_http_status(:no_content)

    get '/api/v1/inbox', params: { cnt_only: true }
    expect(parsed_json_response.fetch('inbox').fetch('inbox_count')).to eq(0)
  end

  it 'deletes attachments beyond the 50-file inbox display limit' do
    files = create_list(:attachment, 51, attachable: dataset, file_path: nil, file_data: nil)

    delete "/api/v1/containers/#{dataset.id}"

    expect(response).to have_http_status(:no_content)
    expect(Attachment.where(id: files.map(&:id) + [attachment.id])).to be_empty
  end

  it 'deletes files throughout a device folder while leaving sibling folders untouched' do
    second_dataset = create(:container, parent: device_box, container_type: 'dataset')
    second_file = create(:attachment, attachable: second_dataset, created_for: user.id)
    sibling_box = create(:container, parent: root, container_type: 'sender_box_69')
    sibling_dataset = create(:container, parent: sibling_box, container_type: 'dataset')
    sibling_file = create(:attachment, attachable: sibling_dataset, created_for: user.id)

    delete "/api/v1/containers/#{device_box.id}"

    expect(response).to have_http_status(:no_content)
    expect(Attachment.where(id: [attachment.id, second_file.id])).to be_empty
    expect(sibling_file.reload.attachable).to eq(sibling_dataset)
  end

  it 'preserves the container and its files when authorization fails' do
    other_user = create(:person)
    allow_any_instance_of(WardenAuthentication).to receive(:current_user).and_return(other_user) # rubocop:disable RSpec/AnyInstance

    delete "/api/v1/containers/#{dataset.id}"

    expect(response).to have_http_status(:unauthorized)
    expect(dataset.reload.deleted_at).to be_nil
    expect(attachment.reload.attachment.exists?).to be(true)
  end

  it 'preserves attachments and rolls back earlier container deletions when a descendant refuses deletion' do
    allow_any_instance_of(Container).to receive(:destroy!).and_wrap_original do |method| # rubocop:disable RSpec/AnyInstance
      raise ActiveRecord::RecordNotDestroyed, 'Dataset deletion rejected' if method.receiver.id == dataset.id

      method.call
    end

    delete "/api/v1/containers/#{device_box.id}"

    expect(response).to have_http_status(:unprocessable_entity)
    expect([device_box.reload.deleted_at, dataset.reload.deleted_at, attachment.reload.deleted_at]).to all(be_nil)
    expect(attachment.attachment.exists?).to be(true)
  end

  it 'rolls back container deletion if an attachment refuses deletion' do
    allow_any_instance_of(Attachment).to receive(:destroy!).and_raise( # rubocop:disable RSpec/AnyInstance
      ActiveRecord::RecordNotDestroyed, 'Attachment deletion rejected'
    )

    delete "/api/v1/containers/#{dataset.id}"

    expect(response).to have_http_status(:unprocessable_entity)
    expect([dataset.reload.deleted_at, attachment.reload.deleted_at]).to all(be_nil)
    expect(attachment.attachment.exists?).to be(true)
  end
end
