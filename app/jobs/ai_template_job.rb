# frozen_string_literal: true

class AiTemplateJob < ApplicationJob
  queue_as :ai_template

  DESIGNER_PAGE = {
    'element' => 'designer-elements',
    'segment' => 'designer-segments',
    'dataset' => 'designer-datasets',
  }.freeze

  def self.context_class(helpers)
    Class.new do
      include Labimotion::GenericHelpers
      include helpers

      attr_reader :current_user

      def initialize(current_user, parent_klass = nil)
        @current_user = current_user
        @klass = parent_klass
      end
    end
  end

  CONTEXTS = {
    'element' => context_class(Labimotion::ElementHelpers),
    'segment' => context_class(Labimotion::SegmentHelpers),
    'dataset' => context_class(Labimotion::DatasetHelpers),
  }.freeze

  def perform(kind, params, user_id, element_klass_id = nil, generation_id = nil)
    user = User.find_by(id: user_id)
    return if user.nil?

    generation = generation_id && Labimotion::AiGeneration.find_by(id: generation_id)
    parent = element_klass_id && Labimotion::ElementKlass.find_by(id: element_klass_id)
    result = generate(kind, params.deep_symbolize_keys, user, parent)

    finish(generation, result)
    if result[:status] == 'success'
      notify_success(kind, result[:record], user)
    else
      notify_failure(result[:message], user)
    end
  rescue StandardError => e
    Delayed::Worker.logger.error(e)
    finish(generation, { status: 'error', message: e.message })
    notify_failure(e.message, user) if user
  end

  def max_attempts
    1
  end

  private

  def finish(generation, result)
    return if generation.nil?

    if result[:status] == 'success'
      generation.done!(result[:record])
    else
      generation.failed!(result[:message])
    end
  end

  def generate(kind, params, user, parent)
    context = CONTEXTS[kind.to_s]
    return { status: 'error', message: "Unknown template kind #{kind}" } if context.nil?

    ctx = context.new(user, parent)
    case kind.to_s
    when 'element' then ctx.create_ai_element_klass(params, user)
    when 'segment' then ctx.create_ai_segment_klass(user, params)
    else ctx.create_ai_dataset_klass(params, user)
    end
  end

  def notify_success(kind, record, user)
    label = record&.label.presence || 'template'
    page = DESIGNER_PAGE[kind.to_s]
    url = record && page ? "/mydb?labimotion=#{page}&fine_tune=#{record.uuid}" : nil
    ping(
      user,
      "The AI template '#{label}' is ready. It was created inactive — open it to review and fine-tune it.",
      level: 'success', url: url, url_title: 'Open and fine-tune',
    )
  end

  def notify_failure(message, user)
    ping(user, "The AI template could not be generated: #{message}", level: 'error')
  end

  def ping(user, text, level:, url: nil, url_title: nil)
    channel = Channel.find_by(subject: Channel::AI_TEMPLATE_NOTIFICATION)
    return if channel.nil?

    content = { data: text, level: level, autoDismiss: 0 }
    content[:url] = url if url
    content[:urlTitle] = url_title if url_title

    Message.create_msg_notification(
      channel_id: channel.id,
      message_content: content,
      message_from: user.id,
      message_to: [user.id],
    )
  rescue StandardError => e
    Delayed::Worker.logger.error(e)
    nil
  end
end
