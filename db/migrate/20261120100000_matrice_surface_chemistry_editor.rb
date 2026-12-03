# frozen_string_literal: true

class MatriceSurfaceChemistryEditor < ActiveRecord::Migration[6.1]
  MATRICE_NAME = 'surfaceChemistryEditor'

  def up
    # Matrice rows are soft-deleted, and the name is unique, so a hidden row is brought back.
    matrice = Matrice.with_deleted.find_or_initialize_by(name: MATRICE_NAME)
    matrice.assign_attributes(
      enabled: true, label: MATRICE_NAME, deleted_at: nil,
      include_ids: [], exclude_ids: [], configs: { editor: 'surfaceChemistry' }
    )
    matrice.save!

    # Recompute every user's matrix so the editor is available to all users right away.
    User.gen_matrix
  end

  def down
    Matrice.with_deleted.find_by(name: MATRICE_NAME)&.really_destroy!
    User.gen_matrix
  end
end
