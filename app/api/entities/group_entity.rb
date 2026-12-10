module Entities
  class GroupEntity < ApplicationEntity
    expose :id, documentation: { type: "Integer", desc: "Group's unique id"}
    expose :name, documentation: { type: "String", desc: "Group's name" }
    expose :initials, documentation: { type: "String", desc: "initials" }
    expose :users, as: 'users', using: Entities::UserSimpleEntity
    expose :admins, as: 'admins', using: Entities::UserSimpleEntity
    expose :is_admin, documentation: { type: 'Boolean', desc: 'current user administrates this group' }

    private

    def is_admin # rubocop:disable Naming/PredicatePrefix, Naming/PredicateMethod
      object.administrated_by?(current_user)
    end
  end
end
