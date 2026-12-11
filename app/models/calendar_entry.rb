# frozen_string_literal: true

# == Schema Information
#
# Table name: calendar_entries
#
#  id             :bigint           not null, primary key
#  created_by     :integer          not null
#  description    :string
#  end_time       :datetime
#  eventable_type :string
#  kind           :string
#  start_time     :datetime
#  status         :string
#  title          :string
#  created_at     :datetime         not null
#  updated_at     :datetime         not null
#  eventable_id   :bigint
#
# Indexes
#
#  index_calendar_entries_on_created_by                       (created_by)
#  index_calendar_entries_on_eventable_type_and_eventable_id  (eventable_type,eventable_id)
#
class CalendarEntry < ApplicationRecord
  belongs_to :eventable, polymorphic: true, optional: true
  belongs_to :creator, foreign_key: :created_by, class_name: 'User', inverse_of: :calendar_entries

  has_many :calendar_entry_notifications, dependent: :destroy

  # used to include ordered collection
  has_many :ordered_calendar_entry_notifications, -> { order(created_at: :desc) },
           class_name: 'CalendarEntryNotification',
           inverse_of: :calendar_entry,
           dependent: :destroy

  validates :title, :start_time, :end_time, presence: true
  after_validation :check_time_range, on: %i[create update]

  scope :for_range, lambda { |start_time, end_time|
    where('end_time > :start_time AND start_time < :end_time', start_time: start_time, end_time: end_time)
  }
  scope :for_event, ->(id, type) { where(eventable_id: id, eventable_type: [type, type.underscore]) if id && type }
  scope :for_user, ->(user_id) { where(created_by: user_id) if user_id }

  def notified_users
    ordered_calendar_entry_notifications.map do |notification|
      "#{notification.user.name} - #{notification.created_at.strftime('%d.%m.%y %H:%M')} - #{notification.status}"
    end.join("\n")
  end

  def ical_for(user)
    calendar = Icalendar::Calendar.new

    calendar.event do |event|
      event.dtstart = start_time.strftime('%Y%m%dT%H%M%SZ')
      event.dtend = end_time.strftime('%Y%m%dT%H%M%SZ')
      event.summary = title
      event.description = plain_text_content_for(user)
      event.x_alt_desc = Icalendar::Values::Text.new(html_content_for(user), 'FMTTYPE' => 'text/html')
    end

    calendar.publish
    calendar.to_ical
  end

  def link_to_element_for(user)
    collection = collection_for(user)
    return unless collection

    url = Rails.application.config.root_url.chomp('/')
    "#{url}/mydb/collection/#{collection.id}/#{eventable_type.underscore}/#{eventable_id}"
  end

  def create_messages(user_ids, type)
    User.where(id: user_ids).find_each do |user|
      Message.create_msg_notification(
        channel_subject: Channel::CALENDAR_ENTRY,
        message_from: creator.id,
        message_to: [user.id],
        level: 'info',
        data_args: {
          creator_name: creator.name,
          type: type,
          kind: kind.to_s.capitalize,
          range: range,
          title: title,
        },
        eventable_type: eventable_type,
        eventable_id: eventable_id,
        url: link_to_element_for(user),
      )
    end
  end

  def send_emails(user_ids, type)
    User.where(id: user_ids).find_each do |user|
      CalendarMailer.send_mail(self, user, type).deliver_now
    end
  end

  def collection_for(user)
    # eventable_type is stored as the API got it, so it may name no element class
    klass = eventable_type.to_s.camelize.safe_constantize
    element = klass.find_by(id: eventable_id) if klass.is_a?(Class) && klass < ActiveRecord::Base
    element&.collections&.find_by(user_id: user.id)
  end

  def range
    "#{I18n.l(start_time, format: :eln_timestamp)} - #{I18n.l(end_time, format: :eln_timestamp)}"
  end

  private

  def html_content_for(user)
    [
      description.to_s.gsub('\n', '<br>'),
      "Link: <a href=#{link_to_element_for(user)}>Show details</a>",
    ].compact.join('<br>')
  end

  def plain_text_content_for(user)
    [
      description,
      "Link: #{link_to_element_for(user)}",
    ].compact.join("\n")
  end

  def check_time_range
    return if start_time < end_time

    former_start_time = start_time
    self.start_time = end_time
    self.end_time = former_start_time
  end
end
