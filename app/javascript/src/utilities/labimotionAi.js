import UIStore from 'src/stores/alt/stores/UIStore';

const flags = () => {
  const state = UIStore.getState();
  return state.labimotionAi || state.labimotion_ai;
};

export const aiFeatures = () => flags();
