# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Versioning::Serializers::ContainerSerializer do
  let(:user) { create(:user) }
  let(:content_before) { '{"ops":[{"insert":"first"}]}' }
  let(:content_mid) { '{"ops":[{"insert":"second"}]}' }
  let(:content_after) { '{"ops":[{"insert":"third"}]}' }

  def edit_metadata(container, changes)
    container.update!(extended_metadata: container.extended_metadata.merge(changes))
  end

  def content_changes(container)
    container_with_log_data = Container.with_log_data.find(container.id)
    described_class.call(container_with_log_data, 'Dataset')
                   .flat_map { |entry| entry[:changes]['extended_metadata.content'] }
                   .compact
  end

  it 'keeps a sibling extended_metadata sub-key from blanking out an untouched one' do
    container = create(:container, extended_metadata: { 'content' => content_before })
    as_request { edit_metadata(container, 'content' => content_mid) }
    # This version only changes `status`; Logidze's jsonb diff only stores the sub-keys that
    # actually changed, so it does not mention `content` at all.
    as_request { edit_metadata(container, 'status' => 'Confirmed') }
    as_request { edit_metadata(container, 'content' => content_after) }

    # [creation (blank -> content_before), content_before -> content_mid, content_mid -> content_after].
    # The status-only version contributes no entry of its own, since content didn't change in it.
    #
    # Without the deep-merge fix, the intervening status-only version wipes out the previously
    # known content from the running "base" state, so the last old_value would come back {}.
    expect(content_changes(container).map { |change| [change[:old_value], change[:new_value]] }).to eq(
      [
        [{}, JSON.parse(content_before)],
        [JSON.parse(content_before), JSON.parse(content_mid)],
        [JSON.parse(content_mid), JSON.parse(content_after)],
      ],
    )
  end

  it 'keeps the creation-snapshot content when the first edit only touches a sibling sub-key' do
    # Logidze's creation snapshot stores object-typed columns as JSON strings rather than
    # hashes, so the first update is the one that has to merge onto a stringified base.
    container = create(:container, extended_metadata: { 'content' => content_before })
    as_request { edit_metadata(container, 'status' => 'Confirmed') }
    as_request { edit_metadata(container, 'content' => content_after) }

    expect(content_changes(container).map { |change| [change[:old_value], change[:new_value]] }).to eq(
      [
        [{}, JSON.parse(content_before)],
        [JSON.parse(content_before), JSON.parse(content_after)],
      ],
    )
  end

  it 'keeps every sub-key change when one request saves the container more than once' do
    container = create(:container, extended_metadata: { 'content' => content_before })
    as_request do
      edit_metadata(container, 'content' => content_after)
      edit_metadata(container, 'status' => 'Confirmed')
    end

    expect(content_changes(container).last.values_at(:old_value, :new_value))
      .to eq [JSON.parse(content_before), JSON.parse(content_after)]
  end

  it 'keeps changes made outside a request (no version uuid) in time order' do
    container = create(:container, extended_metadata: { 'content' => content_before })
    edit_metadata(container, 'content' => content_mid) # e.g. a background job
    as_request { edit_metadata(container, 'content' => content_after) }
    edit_metadata(container, 'content' => content_before)

    expect(content_changes(container).map { |change| [change[:old_value], change[:new_value]] }).to eq(
      [
        [{}, JSON.parse(content_before)],
        [JSON.parse(content_before), JSON.parse(content_mid)],
        [JSON.parse(content_mid), JSON.parse(content_after)],
        [JSON.parse(content_after), JSON.parse(content_before)],
      ],
    )
  end

  it 'surfaces clearing the whole column, even though the logged diff for it is empty' do
    container = create(:container, extended_metadata: { 'content' => content_before, 'status' => 'Confirmed' })
    as_request { container.update!(extended_metadata: {}) }
    as_request { edit_metadata(container, 'kind' => 'NMR') }

    expect(content_changes(container).map { |change| [change[:old_value], change[:new_value]] }).to eq(
      [
        [{}, JSON.parse(content_before)],
        [JSON.parse(content_before), {}],
      ],
    )
  end

  it 'drops a removed sub-key while keeping its siblings' do
    container = create(:container, extended_metadata: { 'content' => content_before, 'status' => 'Confirmed' })
    as_request { container.update!(extended_metadata: container.extended_metadata.except('status')) }
    as_request { edit_metadata(container, 'content' => content_after) }

    entries = described_class.call(Container.with_log_data.find(container.id), 'Dataset')
    status_changes = entries.filter_map { |entry| entry[:changes]['extended_metadata.status'] }
    expect(status_changes.map { |change| [change[:old_value], change[:new_value]] }).to eq(
      [[nil, 'Confirmed'], ['Confirmed', nil]],
    )
    expect(content_changes(container).last.values_at(:old_value, :new_value))
      .to eq [JSON.parse(content_before), JSON.parse(content_after)]
  end

  describe 'parsing stringified hashes' do
    let(:serializer) { described_class.new(record: create(:container)) }

    {
      '{"status": "Confirmed"}' => { 'status' => 'Confirmed' }, # JSON
      '{status: Confirmed}' => { 'status' => 'Confirmed' }, # not JSON, read as YAML
      '{not: [valid' => '{not: [valid', # neither: left as is
      'plain text' => 'plain text',
      nil => nil,
    }.each do |value, expected|
      it "parses #{value.inspect} to #{expected.inspect}" do
        expect(serializer.send(:stringified_hash, value)).to eq expected
      end
    end
  end

  it 'does not surface a diff when the editor autosaves its empty-delta placeholder' do
    # A Quill editor that nobody typed into still autosaves {"ops":[{"insert":"\n"}]} - visually
    # empty, but not the same JSON value as the nil the container started with.
    container = create(:container, extended_metadata: {})
    as_request { edit_metadata(container, 'content' => '{"ops":[{"insert":"\n"}]}') }

    expect(content_changes(container)).to be_empty
  end

  it 'still surfaces a diff when real content is cleared back to the empty-delta placeholder' do
    container = create(:container, extended_metadata: { 'content' => content_before })
    as_request { edit_metadata(container, 'content' => '{"ops":[{"insert":"\n"}]}') }

    changes = content_changes(container)
    expect(changes.size).to eq 2 # creation (blank -> content_before), then content_before -> blank
    expect(changes.last[:old_value]).to eq JSON.parse(content_before)
    expect(changes.last[:new_value]).to eq({})
  end

  # The extended metadata is an hstore that keeps what PUT /containers is sent: hyperlinks, and the content of a
  # container other than an analysis, are stored as plain text (see ContainerEntity).
  it 'serializes content and hyperlinks stored as plain text' do
    container = create(:container, extended_metadata: { 'content' => 'plain', 'hyperlinks' => 'https://a.example' })
    as_request { edit_metadata(container, 'content' => 'edited', 'hyperlinks' => 'https://b.example') }

    record = Container.with_log_data.find(container.id)
    changes = described_class.call(record, 'Dataset').map { |entry| entry[:changes] }
    expect(content_changes(container).last[:new_value]).to eq({ 'ops' => [{ 'insert' => 'edited' }] })
    expect(changes.filter_map { |c| c['extended_metadata.hyperlinks'] }.last[:new_value]).to eq('https://b.example')
  end
end
