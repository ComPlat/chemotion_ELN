class MatriceSurfaceChemistryEditor < ActiveRecord::Migration[6.1]
  MATRICE_NAME = 'surfaceChemistryEditor'.freeze

  def up
    return if Matrice.find_by(name: MATRICE_NAME)

    Matrice.create(
      name: MATRICE_NAME, enabled: false, label: MATRICE_NAME,
      include_ids: [], exclude_ids: [], configs: { editor: 'surfaceChemistry' }
    )
  end

  def down
    Matrice.where(name: MATRICE_NAME).destroy_all
  end
end
