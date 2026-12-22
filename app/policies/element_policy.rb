class ElementPolicy
  # A SequenceBasedMacromolecule is not itself collected: its collections are those of its
  # samples (SequenceBasedMacromolecule#collections), so it is shared at the samples' detail level.
  # collection_shares has no sequencebasedmacromolecule_detail_level column.
  DETAIL_LEVEL_ELEMENT_NAMES = {
    'SequenceBasedMacromolecule' => 'sequencebasedmacromoleculesample',
  }.freeze

  # Element types that collection_shares carries no detail-level column for. Their entities expose
  # every field to any reader, so a share grants them at full detail: a detail-level check passes
  # whenever the record is shared with the user at all.
  WITHOUT_DETAIL_LEVEL = %w[Vessel].freeze

  # Element types whose copy also carries elements of another type, as the client received them:
  # a reaction copy rebuilds its materials from the reaction payload, where each sample is redacted
  # at the sample detail level. Maps the detail-level column to the association that holds the
  # nested elements; a column only counts when the record actually has such elements. SBMM
  # reactants are not listed: their entity redacts nothing, so they always arrive in full.
  NESTED_COPY_DETAIL_LEVELS = {
    'Reaction' => { 'sample_detail_level' => :samples },
  }.freeze

  attr_reader :user, :record

  def initialize(user, record)
    @user = user
    @record = record
  end

  def self.update?(user, record)
    new(user, record).update?
  end

  # A user can read/write/share an element if
  # 1. there exists an unshared collection which he owns and that contains the element or
  # 2. the user has been shared a collection containing the element with an according permission level
  def read?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_at_least?(:read_elements)
  end

  # Editing requires a full detail level on a shared element, not just edit permission.
  # The two axes are independent: a sharee below the anonymization threshold receives the
  # redaction placeholders ('***', [], {}) for the fields their level hides, and — since the
  # write path (declared attributes, nested materials via UpdateMaterials, variations) has no
  # way to tell an echoed placeholder from a genuine edit — saving would overwrite the owner's
  # real data with those placeholders. Gating the whole write on full detail closes every such
  # path at once.
  # This is the only real gate against that: frontend heuristics like Element#isMethodDisabled
  # / Element#serialize's '***' filter (app/javascript/src/models/Element.js) are best-effort
  # UI hints that can't reliably detect Hash/Array-shaped placeholders, not a security boundary.
  #
  # Scope, though: #record_shared_with_minimum_detail_level? below derives its column from
  # record.class, so this gates writes to *this record type's own* fields only. Detail levels are
  # per element type and independent, and ApplicationEntity anonymizes each nested entity against
  # detail_levels[nested_object.class] — so a collection shared at reaction_detail_level 10 with
  # sample_detail_level 1 passes this check for the Reaction while its nested samples still arrive
  # anonymized, and Usecases::Reactions::UpdateMaterials assigns them unconditionally. Nested
  # elements of a different type therefore need their own check; do not read this method as
  # covering them.
  def update?
    return false unless user_and_record_present?

    record_is_in_own_collection? ||
      (record_shared_with_at_least?(:edit_elements) && record_shared_with_minimum_detail_level?(10))
  end

  # Copying creates a new element owned by the user and leaves the original's data untouched, so it
  # needs read access, not edit permission: any share level qualifies. (A reaction copy does split
  # its materials from the original's samples, so those gain a descendant owned by the copier, as a
  # split always does.) What copying needs is the full detail level on everything the copy takes
  # from the client. Below it the client holds the redaction placeholders ('***', [], {}) for the
  # hidden fields, and a copy would persist them into the new element. That covers the record type's
  # own column and, for types listed in {NESTED_COPY_DETAIL_LEVELS}, the columns of the nested
  # elements it has. Each column is checked across all the user's shares of the record's
  # collections, the way {ElementDetailLevelCalculator} resolves the levels the entities redact
  # with. Copied attachments are checked again, file by file, in {Usecases::Attachments::Copy}; the
  # target collection is checked by the create endpoints (+writable_by+).
  #
  # Memoized: entities nested in a reaction share its policy and ask once per material.
  def copy?
    return @copy if defined?(@copy)

    @copy = user_and_record_present? &&
            (record_is_in_own_collection? || shared_copy_at_full_detail?)
  end

  # "Propagate this element onward" — the right to carry it into another collection. Bundled with
  # add_elements: being allowed to add an element somewhere is the same right as being allowed to
  # take it from where it is.
  def share?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_at_least?(:add_elements)
  end

  # Destroying the element *record* (soft-delete) is owner-only. A sharee at :remove_elements may
  # unlink the element from the shared collection (Usecases::Collections::RemoveElements) but never
  # destroy it out from under the owner.
  def destroy?
    return false unless user_and_record_present?

    record_is_in_own_collection?
  end

  def read_dataset?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_minimum_detail_level?(3)
  end

  # Whether the record's structural data (e.g. a Sample's molfile, see SampleEntity's
  # `anonymize_below: 1`) is visible to the user, as opposed to merely being able to see that
  # the record exists (see #read?).
  def read_structure?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_minimum_detail_level?(1)
  end

  # Whether the user holds full (owner-equivalent) detail access to the record on *this record
  # type's own* detail-level column (e.g. reaction_detail_level for a Reaction) — narrower than
  # Collection.full_detail_access_ids, which additionally requires every other element type's
  # detail level to be at OWNER_LEVEL too, since it gates exporting the whole collection raw. Used
  # where an operation would expose more than the record's own fields, e.g. a Reaction's composed
  # report scheme, which is only exposed to a sharee at ReactionEntity's `anonymize_below: 10`.
  def read_full_detail?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_minimum_detail_level?(Collection::OWNER_LEVEL)
  end

  def import?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_at_least?(:add_elements)
  end

  def pass_ownership?
    return false unless user_and_record_present?

    record_is_in_own_collection? || record_shared_with_at_least?(:pass_ownership)
  end

  private

  def user_and_record_present?
    # This policy grants access through collections; other record types have no applicable grant.
    user.present? && record.present? && record.respond_to?(:collections)
  end

  def record_is_in_own_collection?
    record.collections.where(user: user).any?
  end

  # @param level_key [Symbol] a {CollectionShare::PERMISSION_LEVELS} key
  def record_shared_with_at_least?(level_key)
    record
      .collections
      .shared_with_minimum_permission_level(user, CollectionShare.permission_level(level_key))
      .any?
  end

  def detail_level_field
    element_name = DETAIL_LEVEL_ELEMENT_NAMES[record.class.name] ||
                   Labimotion::Utils.element_name_dc(record.class.to_s)
    "#{element_name}_detail_level"
  end

  def record_shared_with_minimum_detail_level?(detail_level)
    return record_shared_with_at_least?(:read_elements) if WITHOUT_DETAIL_LEVEL.include?(record.class.name)

    record
      .collections
      .shared_with_minimum_detail_level(user, detail_level_field, detail_level)
      .any?
  end

  # Full detail on the record type's own column and on the nested columns a copy carries.
  #
  # Resolved over the same shares {ElementDetailLevelCalculator} renders the element with
  # (+shared_collections_for+), so Copy is offered exactly when the client received the full data.
  # That relation leaves out collections of a deleted owner, whose elements are shown redacted.
  def shared_copy_at_full_detail?
    return record_shared_with_at_least?(:read_elements) if WITHOUT_DETAIL_LEVEL.include?(record.class.name)

    ([detail_level_field] + nested_copy_detail_fields).all? do |field|
      record
        .collections
        .shared_collections_for(user)
        .exists?(collection_shares: { field => Collection::OWNER_LEVEL.. })
    end
  end

  # The detail-level columns of the nested elements a copy of the record carries, limited to the
  # nested types the record actually has.
  def nested_copy_detail_fields
    NESTED_COPY_DETAIL_LEVELS.fetch(record.class.name, {}).filter_map do |field, association|
      field if record.public_send(association).exists?
    end
  end
end
