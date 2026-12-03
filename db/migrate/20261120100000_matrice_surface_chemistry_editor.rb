class MatriceSurfaceChemistryEditor < ActiveRecord::Migration[6.1]
  MATRICE_NAME = 'surfaceChemistryEditor'.freeze

  def up
    matrice = Matrice.find_or_initialize_by(name: MATRICE_NAME)
    matrice.assign_attributes(
      enabled: true, label: MATRICE_NAME,
      include_ids: [], exclude_ids: [], configs: { editor: 'surfaceChemistry' }
    )
    matrice.save!

    # Recompute every user's matrix so the editor is available to all users right away.
    User.gen_matrix
  end

  def down
    Matrice.where(name: MATRICE_NAME).destroy_all
    User.gen_matrix
  end
end
