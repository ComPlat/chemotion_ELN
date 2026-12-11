/* eslint-disable class-methods-use-this */
import alt from 'src/stores/alt/alt';
import TextTemplatesFetcher from 'src/fetchers/TextTemplatesFetcher';

class TextTemplateActions {
  fetchTextTemplates(elementName) {
    return (dispatch) => {
      TextTemplatesFetcher.fetchTextTemplates(elementName)
        .then(result => dispatch(result || {}))
        .catch((errorMessage) => { console.log(errorMessage); });
    };
  }

  fetchPredefinedTemplateNames() {
    return (dispatch) => {
      TextTemplatesFetcher.fetchPredefinedTemplateNames()
        .then(result => dispatch(result || []))
        .catch((errorMessage) => { console.log(errorMessage); });
    };
  }

  fetchPredefinedTemplateByNames(names) {
    return (dispatch) => {
      TextTemplatesFetcher.fetchPredefinedTemplateByNames(names)
        .then(result => dispatch(result || []))
        .catch((errorMessage) => { console.log(errorMessage); });
    };
  }

  fetchPersonalTemplates() {
    return (dispatch) => {
      TextTemplatesFetcher.fetchPersonalTemplates()
        .then(result => dispatch(result || []))
        .catch((errorMessage) => { console.log(errorMessage); });
    };
  }

  fetchGroupTemplates() {
    return (dispatch) => {
      TextTemplatesFetcher.fetchGroupTemplates()
        .then(result => dispatch(result || []))
        .catch((errorMessage) => { console.log(errorMessage); });
    };
  }

  updateTextTemplates(elName, templates) {
    return (dispatch) => {
      TextTemplatesFetcher.updateTextTemplates(elName, templates)
        .then((result) => {
          if (result) {
            dispatch({ [elName]: templates });
          }
        }).catch((errorMessage) => {
          console.log(errorMessage);
        });
    };
  }
}

export default alt.createActions(TextTemplateActions);
