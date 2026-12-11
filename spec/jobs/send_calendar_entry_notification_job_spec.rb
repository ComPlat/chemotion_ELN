# frozen_string_literal: true

require 'rails_helper'

RSpec.describe SendCalendarEntryNotificationJob do
  describe 'perform' do
    let(:user1) { create(:person) }
    let(:user2) { create(:person) }
    let(:sample_calendar_entry) { create(:calendar_entry, :sample) }
    let(:sample) { sample_calendar_entry.eventable }
    let(:args) { [sample_calendar_entry.id, [user1.id, user2.id], :created] }

    it 'sends emails and creates notifications to given users' do
      collection1 = create(:collection, user_id: user1.id)
      sample.collections_samples.create(collection_id: collection1.id)

      collection2 = create(:collection, user_id: user2.id)
      sample.collections_samples.create(collection_id: collection2.id)

      Channel.create_with(
        channel_type: 8,
        msg_template: {
          data: '%{creator_name} %{type} calendar entry %{kind}: %{range} %{title}.',
          action: 'CalendarActions.navigateToElement',
          eventable_type: '%{eventable_type}',
          eventable_id: '%{eventable_id}',
        },
      ).find_or_create_by(subject: Channel::CALENDAR_ENTRY)

      expect { described_class.perform_now(*args) }.to change { ActionMailer::Base.deliveries.count }.by(2)
      expect { described_class.perform_now(*args) }.to change(Message, :count).by(2)
    end

    it 'notifies about an entry without kind' do
      sample_calendar_entry.update!(kind: nil)
      collection = create(:collection, user_id: user1.id)
      sample.collections_samples.create(collection_id: collection.id)
      Channel.create_with(
        channel_type: 8,
        msg_template: { data: '%<creator_name>s %<type>s calendar entry %<kind>s: %<range>s %<title>s.' },
      ).find_or_create_by(subject: Channel::CALENDAR_ENTRY)

      expect { described_class.perform_now(sample_calendar_entry.id, [user1.id], :created) }
        .to change { ActionMailer::Base.deliveries.count }.by(1)
        .and change(Message, :count).by(1)
    end
  end
end
