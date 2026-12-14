# frozen_string_literal: true

# == Schema Information
#
# Table name: containers
#
#  id                 :integer          not null, primary key
#  ancestry           :string
#  containable_type   :string
#  container_type     :string
#  deleted_at         :datetime
#  description        :text
#  extended_metadata  :hstore
#  name               :string
#  plain_text_content :text
#  created_at         :datetime         not null
#  updated_at         :datetime         not null
#  containable_id     :integer
#  parent_id          :integer
#
# Indexes
#
#  index_containers_on_containable  (containable_type,containable_id)
#  index_containers_on_parent_id    (parent_id) WHERE (deleted_at IS NULL)
#

class Container < ApplicationRecord
  has_logidze
  acts_as_paranoid
  include ElementCodes
  include Labimotion::Datasetable

  belongs_to :containable, polymorphic: true, optional: true
  has_many :attachments, as: :attachable

  around_save :content_to_plain_text,
              if: -> { extended_metadata_changed? && extended_metadata && extended_metadata['content'].present? }
  # TODO: dependent destroy for attachments should be implemented when attachment get paranoidized instead of this DJ
  before_destroy :destroy_datasetable
  # after_destroy :delete_attachment

  has_closure_tree

  scope :analyses_for_root, lambda { |root_id|
    where(container_type: 'analysis').joins(
      "inner join container_hierarchies ch on ch.generations = 2
      and ch.ancestor_id = #{root_id} and ch.descendant_id = containers.id ",
    )
  }

  def analyses
    Container.analyses_for_root(id)
  end

  def root_element
    root&.containable
  end

  def analyses_container
    children.find_by!(container_type: 'analyses')
  end

  # The analysis containers below the analyses container of a root container; none for an element saved without
  # a container (e.g. through the API).
  def self.analyses_of(root)
    analyses_container = root&.children&.find_by(container_type: 'analyses')
    return none unless analyses_container

    analyses_container.children.where(container_type: 'analysis')
  end

  def self.create_root_container(**args)
    root_con = Container.create(name: 'root', container_type: 'root', **args)
    root_con.children.create(container_type: 'analyses')
    root_con
  end

  def create_analysis_with_dataset!(name:)
    transaction do
      analysis = children.create!(
        container_type: 'analysis',
        name: name,
      )

      analysis.children.create!(
        container_type: 'dataset',
        name: name,
      )
    end
  end

  # Returns the [variation_id, analysis_id] pair to link this attachment to, without
  # touching the root element - callers batch these across a whole request and resolve
  # the root element once, instead of paying a lookup + save per attachment.
  def variation_link_for(attachment)
    return unless container_type == 'dataset'

    variation = Attachment.variation_id_from(attachment.filename)
    return if variation.blank?

    [variation, parent_id]
  end

  private

  def delete_attachment
    if Rails.env.production?
      attachments.each do |attachment|
        attachment.delay(run_at: 96.hours.from_now, queue: 'attachment_deletion').destroy!
      end
    else
      attachments.each(&:destroy!)
    end
  end

  def content_to_plain_text
    yield
    update_content_to_plain_text
  end

  # rubocop:disable Rails/SkipsModelValidations
  def update_content_to_plain_text
    plain_text = Chemotion::QuillToPlainText.convert(extended_metadata['content'])
    return if plain_text.blank?

    update_columns(plain_text_content: plain_text)
  # we dont want to raise any error if the plain text content is not updated
  rescue StandardError => e
    Rails.logger.error("Error while converting content to plain text: #{e.message}")
  end
  # rubocop:enable Rails/SkipsModelValidations

  handle_asynchronously :update_content_to_plain_text, queue: 'plain_text_container_content'
end
