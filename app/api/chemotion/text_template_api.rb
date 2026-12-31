# frozen_string_literal: true

module Chemotion
  class TextTemplateAPI < Grape::API
    rescue_from ActiveRecord::RecordNotFound do
      error!('404 Not found', 404)
    end

    rescue_from ActiveRecord::RecordInvalid do |e|
      error!(e.record.errors.full_messages.join(', '), 422)
    end

    rescue_from ActiveRecord::RecordNotUnique do
      error!('Name has already been taken', 422)
    end

    helpers do
      def authorize_global_text_template_editor!
        return if Admin.exists?(id: current_user.id) || current_user.global_text_template_editor

        error!('401 Unauthorized', 401)
      end
    end

    resource :text_templates do
      params do
        requires :type, type: String, desc: 'element type'
      end
      get :by_type do
        type = "#{params[:type]}_text_template".classify
        template = if type.in?(TextTemplate::TYPES)
                     current_user.text_templates.find_by(type: type)
                   else
                     current_user.text_templates.find_by(type: 'ElementTextTemplate', name: params[:type])
                   end

        { "#{params[:type]}": template&.data || {} }
      end

      params do
        requires :type, type: String, desc: 'element type'
        requires :data, type: Hash, desc: 'Text template details'
      end
      put :update do
        template = if (type = "#{params[:type]}_text_template".classify).in?(TextTemplate::TYPES)
                     current_user.text_templates.find_by(type: type)
                   else
                     ElementTextTemplate.find_or_initialize_by(user_id: current_user.id, name: params[:type])
                   end
        template.data = params['data']
        template.save!

        present template, with: Entities::TextTemplateEntity
      end

      desc 'Get predefined templates with paging'
      get :predefinedNames do
        { text_templates: PredefinedTextTemplate.order(id: :desc).pluck(:name) }
      end

      desc 'Get predefined templates by name'
      get :by_name do
        template = PredefinedTextTemplate.where(name: params['name'])

        present template, with: Entities::TextTemplateEntity, root: :text_templates
      end

      delete :by_name do
        authorize_global_text_template_editor!

        template = Usecases::TextTemplates::Predefined.new(current_user).destroy(params)
        present template, with: Entities::TextTemplateEntity
      end

      desc 'Update predefined text template'
      params do
        requires :id, type: Integer, desc: 'Text template ID'
        requires :name, type: String, desc: 'Unique predefined template name'
        optional :data, type: Hash, desc: 'Text template details'
      end
      put :predefined_text_template do
        authorize_global_text_template_editor!

        template = Usecases::TextTemplates::Predefined.new(current_user).update(params)
        present template, with: Entities::TextTemplateEntity
      end

      desc 'Create predefined text template'
      params do
        requires :name, type: String, desc: 'Unique predefined template name'
        optional :data, type: Hash, desc: 'Text template details'
      end
      post :predefined_text_template do
        authorize_global_text_template_editor!

        template = Usecases::TextTemplates::Predefined.new(current_user).create(params)
        present template, with: Entities::TextTemplateEntity
      end

      # Personal text templates
      resource :personal do
        desc 'Get all personal templates for current user'
        get do
          templates = PersonalTextTemplate.where(user_id: current_user.id).order(id: :desc)
          present templates, with: Entities::TextTemplateEntity, root: :text_templates
        end

        desc 'Create a personal text template'
        params do
          requires :name, type: String, desc: 'Template name'
          optional :data, type: Hash, desc: 'Template data'
        end
        post do
          template = Usecases::TextTemplates::Personal.new(current_user).create(params)
          present template, with: Entities::TextTemplateEntity
        end

        desc 'Update a personal text template'
        params do
          requires :id, type: Integer, desc: 'Template ID'
          requires :name, type: String, desc: 'Template name'
          optional :data, type: Hash, desc: 'Template data'
        end
        put ':id' do
          template = Usecases::TextTemplates::Personal.new(current_user).update(params)
          present template, with: Entities::TextTemplateEntity
        end

        desc 'Delete a personal text template'
        delete ':id' do
          template = Usecases::TextTemplates::Personal.new(current_user).destroy(params)
          present template, with: Entities::TextTemplateEntity
        end
      end

      resource :group do
        rescue_from Usecases::TextTemplates::Group::Forbidden do
          error!('403 Forbidden', 403)
        end

        helpers do
          def group_templates
            @group_templates ||= Usecases::TextTemplates::Group.new(current_user)
          end

          def present_group_template(template)
            present template, with: Entities::GroupTextTemplateEntity,
                              administrated_group_ids: group_templates.administrated_group_ids
          end
        end

        desc 'Get the text templates of all groups of the current user'
        get do
          present group_templates.list, with: Entities::GroupTextTemplateEntity, root: :text_templates,
                                        administrated_group_ids: group_templates.administrated_group_ids
        end

        desc 'Create a text template for a group the current user administrates'
        params do
          requires :group_id, type: Integer, desc: 'Group ID'
          requires :name, type: String, desc: 'Template name'
          optional :data, type: Hash, desc: 'Template data'
        end
        post do
          present_group_template(group_templates.create(params))
        end

        desc 'Update a group text template'
        params do
          requires :id, type: Integer, desc: 'Template ID'
          requires :name, type: String, desc: 'Template name'
          optional :data, type: Hash, desc: 'Template data'
        end
        put ':id' do
          present_group_template(group_templates.update(params))
        end

        desc 'Delete a group text template'
        params do
          requires :id, type: Integer, desc: 'Template ID'
        end
        delete ':id' do
          present_group_template(group_templates.destroy(params))
        end
      end
    end
  end
end
