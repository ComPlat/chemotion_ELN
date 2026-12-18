# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AiTemplateJob do
  let(:job) { described_class.new }
  let(:user) { create(:person) }
  let(:template) { instance_double(Labimotion::ElementKlass, label: 'Beta', uuid: 'u-1') }
  let!(:generation) do
    Labimotion::AiGeneration.create!(user_id: user.id, kind: 'element', status: 'queued')
  end

  before { allow(job).to receive(:ping) }

  def perform(generation_id = generation.id, kind: 'element')
    job.perform(kind, { 'label' => 'Beta' }, user.id, nil, generation_id)
  end

  it 'marks the generation done with the template it made, and still sends the MyDB notification' do
    allow(job).to receive(:generate).and_return(status: 'success', record: template)

    perform

    expect(generation.reload).to have_attributes(status: 'done', klass_uuid: 'u-1', label: 'Beta', error: nil)
    expect(generation.finished_at).to be_present
    expect(job).to have_received(:ping)
      .with(user, a_string_including("'Beta' is ready"), hash_including(level: 'success'))
  end

  # The keys of the Designer pages in chem-generic-ui's MyLabIMotion, which the link has to match.
  {
    'element' => 'designer-elements',
    'segment' => 'designer-segments',
    'dataset' => 'designer-datasets',
  }.each do |kind, page|
    it "links the notification for a #{kind} template to its Designer in My LabIMotion" do
      allow(job).to receive(:generate).and_return(status: 'success', record: template)

      perform(kind: kind)

      expect(job).to have_received(:ping)
        .with(user, anything, hash_including(url: "/mydb?labimotion=#{page}&fine_tune=u-1"))
    end
  end

  it 'marks the generation failed with the reason the generation gave' do
    allow(job).to receive(:generate).and_return(status: 'error', message: 'provider timeout')

    perform

    expect(generation.reload).to have_attributes(status: 'failed', error: 'provider timeout')
    expect(job).to have_received(:ping).with(user, a_string_including('provider timeout'), level: 'error')
  end

  it 'marks the generation failed when the generation raises' do
    allow(job).to receive(:generate).and_raise(StandardError, 'boom')

    perform

    expect(generation.reload).to have_attributes(status: 'failed', error: 'boom')
  end

  it 'finishes no record when it was queued without one' do
    allow(job).to receive(:generate).and_return(status: 'success', record: template)

    perform(nil)

    expect(generation.reload.status).to eq('queued')
    expect(job).to have_received(:ping)
  end
end
