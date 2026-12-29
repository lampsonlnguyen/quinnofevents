(function () {
  var card = document.querySelector('.bizcard');
  var front = document.getElementById('front'), back = document.getElementById('back');
  var flip = document.getElementById('flip'), share = document.getElementById('share');
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  flip.addEventListener('click', function () {
    var toBack = back.hidden;
    if (!calm) card.classList.add('turning');
    setTimeout(function () {
      front.hidden = toBack;
      back.hidden = !toBack;
      flip.textContent = toBack ? 'Back to my card' : 'Show my QR code';
      window.scrollTo(0, 0);
    }, calm ? 0 : 220);
  });
  card.addEventListener('animationend', function (event) {
    if (event.target === card) card.classList.remove('turning');
  });

  if (navigator.share) {
    share.hidden = false;
    share.addEventListener('click', function () {
      navigator.share({ title: 'Quinn Pham, Quinn of Events', url: 'https://quinnofevents.com/card/' }).catch(function () {});
    });
  }
})();
